create function public.clear_financial_section(p_expected_user_id uuid, p_section text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id then
    raise exception 'Your session changed. Sign in and try again.' using errcode = '28000';
  end if;
  if p_section is null or p_section not in ('transactions', 'investments', 'retirement', 'protection', 'goals', 'liabilities', 'bank_accounts') then
    raise exception 'Choose a valid section to clear.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  lock table public.document_imports, public.document_account_bindings,
    public.financial_goals, public.financial_accounts, public.investment_holdings,
    public.retirement_accounts, public.liabilities, public.protection_policies,
    public.goal_assets, public.asset_allocations, public.goal_contributions,
    public.bank_transactions, public.quick_transactions, public.monthly_cashflow,
    public.monthly_net_worth_snapshots, public.financial_health_snapshots,
    public.duplicate_groups, public.duplicate_entries, public.reconciliation_audit
    in share row exclusive mode;

  if exists (select 1 from public.document_imports where user_id = owner_id and status = 'processing') then
    raise exception 'A statement or passbook import is in progress. Finish or retry it before clearing data.';
  end if;

  if p_section = 'transactions' then
    if exists (
      select 1 from public.bank_transactions b join public.quick_transactions q on q.id = b.matched_quick_id
      where (b.user_id = owner_id) <> (q.user_id = owner_id)
    ) or exists (
      select 1 from public.duplicate_entries e
      join public.duplicate_groups g on g.id = e.duplicate_group_id
      left join public.bank_transactions b on b.id = e.bank_transaction_id
      left join public.quick_transactions q on q.id = e.quick_transaction_id
      where (g.user_id = owner_id) <> (coalesce(b.user_id, q.user_id) = owner_id)
    ) or exists (
      select 1 from public.reconciliation_audit a
      left join public.bank_transactions b on b.id = a.bank_transaction_id
      left join public.quick_transactions q on q.id = a.quick_transaction_id
      left join public.duplicate_groups g on g.id = a.duplicate_group_id
      where (b.id is not null and (a.user_id = owner_id) <> (b.user_id = owner_id))
         or (q.id is not null and (a.user_id = owner_id) <> (q.user_id = owner_id))
         or (g.id is not null and (a.user_id = owner_id) <> (g.user_id = owner_id))
    ) then
      raise exception 'Data linked across accounts prevents this reset. Contact support.';
    end if;
    delete from public.reconciliation_audit where user_id = owner_id;
    delete from public.duplicate_groups where user_id = owner_id;
    perform public.reset_user_transactions(owner_id);

  elsif p_section = 'investments' then
    if exists (
      select 1 from public.bank_transactions b where b.user_id = owner_id and (
        b.investment_holding_id is not null
        or b.investment_account_id in (
          select id from public.financial_accounts where user_id = owner_id
            and balance_type = 'asset' and account_type in ('rd', 'fd', 'brokerage')
        )
        or b.financial_account_id in (
          select id from public.financial_accounts where user_id = owner_id
            and balance_type = 'asset' and account_type in ('rd', 'fd', 'brokerage')
        )
      )
    ) or exists (
      select 1 from public.liabilities l join public.financial_accounts a
        on a.user_id = l.user_id and a.id = l.source_financial_account_id
      where l.user_id = owner_id and a.balance_type = 'asset' and a.account_type in ('rd', 'fd', 'brokerage')
    ) then
      raise exception 'Investments are linked to transactions or liabilities. Remove or reclassify those links first.';
    end if;
    delete from public.investment_holdings where user_id = owner_id;
    delete from public.financial_accounts where user_id = owner_id
      and balance_type = 'asset' and account_type in ('rd', 'fd', 'brokerage');

  elsif p_section = 'retirement' then
    if exists (select 1 from public.bank_transactions where user_id = owner_id
      and investment_retirement_account_id is not null) then
      raise exception 'Retirement accounts are linked to transactions. Remove or reclassify those links in Expenses first.';
    end if;
    delete from public.document_imports where user_id = owner_id and document_kind = 'epf';
    delete from public.document_account_bindings where user_id = owner_id and account_key like 'epf:%';
    delete from public.retirement_accounts where user_id = owner_id;

  elsif p_section = 'protection' then
    if exists (select 1 from public.bank_transactions where user_id = owner_id and protection_category is not null) then
      raise exception 'Protection premium transactions are shown in this section. Remove or reclassify them in Expenses first.';
    end if;
    delete from public.protection_policies where user_id = owner_id;

  elsif p_section = 'goals' then
    if exists (select 1 from public.quick_transactions where user_id = owner_id and goal_id is not null) then
      raise exception 'Goals are linked to transactions. Reassign or delete those transactions first.';
    end if;
    update public.financial_goals set status = 'active' where user_id = owner_id and status = 'archived';
    update public.financial_goals set status = 'active', achieved_at = null, achievement_date_unknown = false
      where user_id = owner_id;
    delete from public.financial_goals where user_id = owner_id;

  elsif p_section = 'liabilities' then
    if exists (select 1 from public.bank_transactions where user_id = owner_id and liability_id is not null) then
      raise exception 'Liabilities are linked to EMI transactions. Remove or reclassify those links in Expenses first.';
    end if;
    delete from public.liabilities where user_id = owner_id;

  elsif p_section = 'bank_accounts' then
    if exists (
      select 1 from public.financial_accounts a
      where a.user_id = owner_id and a.balance_type = 'asset'
        and a.account_type in ('bank', 'savings_account', 'current_account') and (
          exists (select 1 from public.bank_transactions b where b.user_id = owner_id
            and (b.financial_account_id = a.id
              or (b.financial_account_id is null and lower(trim(b.account_label)) = lower(trim(a.name)))))
          or exists (select 1 from public.document_account_bindings v
            join public.bank_transactions b on b.user_id = v.user_id and (
              v.account_key = 'bank-id:' || b.financial_account_id::text
              or (b.financial_account_id is null and v.account_key = 'bank-label:' || lower(trim(b.account_label))))
            where v.user_id = owner_id and v.account_key like 'bank-%'
              and (v.account_key in ('bank-id:' || a.id::text, 'bank-label:' || lower(trim(a.name)))
                or (lower(v.institution) = lower(coalesce(nullif(trim(a.provider), ''), regexp_replace(a.name, ' - [0-9]{4}$', '')))
                  and a.name ~ ' - [0-9]{4}$' and v.account_suffix = right(a.name, 4))))
          or exists (select 1 from public.quick_transactions q where q.user_id = owner_id and q.salary_account_id = a.id)
          or exists (select 1 from public.bank_transactions b where b.user_id = owner_id and b.investment_account_id = a.id)
          or exists (select 1 from public.goal_assets g join public.asset_allocations x
            on x.user_id = g.user_id and x.goal_asset_id = g.id
            where g.user_id = owner_id and g.financial_account_id = a.id)
          or exists (select 1 from public.investment_holdings h where h.user_id = owner_id and h.financial_account_id = a.id)
          or exists (select 1 from public.liabilities l where l.user_id = owner_id and l.source_financial_account_id = a.id)
        )
    ) then
      raise exception 'Bank accounts are linked to transactions, goals or investments. Remove those links first.';
    end if;
    delete from public.document_imports i where i.user_id = owner_id and i.document_kind = 'bank'
      and exists (select 1 from public.financial_accounts a
        where a.user_id = owner_id and a.balance_type = 'asset'
          and a.account_type in ('bank', 'savings_account', 'current_account')
          and (i.account_key in ('bank-id:' || a.id::text, 'bank-label:' || lower(trim(a.name)))
            or exists (select 1 from public.document_account_bindings b
              where b.user_id = owner_id and b.account_key = i.account_key
                and lower(b.institution) = lower(coalesce(nullif(trim(a.provider), ''), regexp_replace(a.name, ' - [0-9]{4}$', '')))
                and a.name ~ ' - [0-9]{4}$' and b.account_suffix = right(a.name, 4))));
    delete from public.document_account_bindings b where b.user_id = owner_id and b.account_key like 'bank-%'
      and exists (select 1 from public.financial_accounts a
        where a.user_id = owner_id and a.balance_type = 'asset'
          and a.account_type in ('bank', 'savings_account', 'current_account')
          and (b.account_key in ('bank-id:' || a.id::text, 'bank-label:' || lower(trim(a.name)))
            or (lower(b.institution) = lower(coalesce(nullif(trim(a.provider), ''), regexp_replace(a.name, ' - [0-9]{4}$', '')))
              and a.name ~ ' - [0-9]{4}$' and b.account_suffix = right(a.name, 4))));
    delete from public.financial_accounts where user_id = owner_id
      and balance_type = 'asset' and account_type in ('bank', 'savings_account', 'current_account');
  end if;

  delete from public.financial_health_snapshots where user_id = owner_id;
  if p_section in ('investments', 'retirement', 'liabilities', 'bank_accounts') then
    delete from public.monthly_net_worth_snapshots where user_id = owner_id;
  end if;
end;
$$;

revoke all on function public.clear_financial_section(uuid, text) from public, anon;
grant execute on function public.clear_financial_section(uuid, text) to authenticated;
