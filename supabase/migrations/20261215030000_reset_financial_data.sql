create function public.reset_financial_data(p_expected_user_id uuid)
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
  delete from public.quick_transactions where user_id = owner_id;
  delete from public.bank_transactions where user_id = owner_id;
  delete from public.document_imports where user_id = owner_id;
  delete from public.document_account_bindings where user_id = owner_id;

  update public.financial_goals set status = 'active' where user_id = owner_id and status = 'archived';
  delete from public.investment_holdings where user_id = owner_id;
  delete from public.retirement_accounts where user_id = owner_id;
  delete from public.liabilities where user_id = owner_id;
  delete from public.financial_accounts where user_id = owner_id;
  update public.financial_goals
    set status = 'active', achieved_at = null, achievement_date_unknown = false
    where user_id = owner_id;
  delete from public.financial_goals where user_id = owner_id;
  delete from public.protection_policies where user_id = owner_id;
  delete from public.monthly_cashflow where user_id = owner_id;
  delete from public.monthly_net_worth_snapshots where user_id = owner_id;
  delete from public.financial_health_snapshots where user_id = owner_id;
end;
$$;

revoke all on function public.reset_financial_data(uuid) from public, anon;
grant execute on function public.reset_financial_data(uuid) to authenticated;
