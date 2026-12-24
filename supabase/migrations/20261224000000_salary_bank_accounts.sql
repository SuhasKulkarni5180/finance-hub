alter table public.quick_transactions
  add column salary_account_id uuid,
  add constraint quick_salary_account_owner_fkey
    foreign key (user_id, salary_account_id)
    references public.financial_accounts(user_id, id)
    deferrable initially deferred;

grant insert (salary_account_id) on public.quick_transactions to authenticated;

create function public.apply_quick_salary_balance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  if tg_op = 'INSERT' then
    if new.transaction_type = 'income' and new.category = 'salary' then
      if new.salary_account_id is null then
        raise exception 'Choose a bank account for this salary.';
      end if;
      update public.financial_accounts set balance = balance + new.amount
        where id = new.salary_account_id and user_id = new.user_id
          and balance_type = 'asset' and account_type in ('bank', 'savings_account', 'current_account');
      get diagnostics changed = row_count;
      if changed = 0 then raise exception 'The selected bank account is no longer available.'; end if;
    elsif new.salary_account_id is not null then
      raise exception 'A salary account can only be selected for salary income.';
    end if;
    return new;
  end if;

  if old.salary_account_id is not null then
    update public.financial_accounts set balance = balance - old.amount
      where id = old.salary_account_id and user_id = old.user_id and balance >= old.amount;
    get diagnostics changed = row_count;
    if changed = 0 and exists (
      select 1 from public.financial_accounts where id = old.salary_account_id and user_id = old.user_id
    ) then
      raise exception 'The bank balance is too low to reverse this salary. Review the balance before deleting it.';
    end if;
  end if;
  return old;
end;
$$;
revoke all on function public.apply_quick_salary_balance() from public, anon, authenticated;

create trigger quick_salary_balance_insert
  before insert on public.quick_transactions for each row execute function public.apply_quick_salary_balance();
create trigger quick_salary_balance_delete
  before delete on public.quick_transactions for each row execute function public.apply_quick_salary_balance();

alter function public.reset_financial_data(uuid) rename to reset_financial_data_before_salary_accounts;
revoke all on function public.reset_financial_data_before_salary_accounts(uuid) from public, anon, authenticated;

create function public.reset_financial_data(p_expected_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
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
  update public.quick_transactions set salary_account_id = null
    where user_id = owner_id and salary_account_id is not null;
  perform public.reset_financial_data_before_salary_accounts(p_expected_user_id);
end;
$$;
revoke all on function public.reset_financial_data(uuid) from public, anon;
grant execute on function public.reset_financial_data(uuid) to authenticated;

create function public.save_manual_bank_account(
  p_id uuid, p_institution text, p_suffix text, p_balance numeric, p_expected_balance numeric
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  account_name text;
  saved_id uuid;
begin
  if owner_id is null then raise exception 'Sign in to manage bank accounts.'; end if;
  if p_institution is null or char_length(trim(p_institution)) not between 1 and 110
      or p_suffix is null or p_suffix !~ '^[0-9]{4}$' then
    raise exception 'Choose a bank and enter the last four digits of the account.';
  end if;
  if p_balance is null or p_balance = 'NaN'::numeric or p_balance < 0
      or p_balance <> trunc(p_balance, 2) or p_balance >= 10000000000000000 then
    raise exception 'Enter a valid balance with at most two decimal places.';
  end if;
  account_name := trim(p_institution) || ' - ' || p_suffix;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  if exists (select 1 from public.financial_accounts
      where user_id = owner_id and account_type in ('bank', 'savings_account', 'current_account')
        and lower(trim(name)) = lower(account_name) and id is distinct from p_id) then
    raise exception 'A bank account with this bank and last four digits already exists.';
  end if;
  if p_id is null then
    insert into public.financial_accounts(user_id, name, account_type, balance_type, balance, provider)
      values (owner_id, account_name, 'savings_account', 'asset', p_balance, trim(p_institution))
      returning id into saved_id;
  else
    update public.financial_accounts set balance = p_balance
      where id = p_id and user_id = owner_id and balance_type = 'asset'
        and account_type in ('bank', 'savings_account', 'current_account')
        and name = account_name
        and balance = p_expected_balance
      returning id into saved_id;
    if saved_id is null then
      raise exception 'The account or its balance changed. Refresh and try again.';
    end if;
  end if;
  return saved_id;
end;
$$;
revoke all on function public.save_manual_bank_account(uuid, text, text, numeric, numeric) from public, anon;
grant execute on function public.save_manual_bank_account(uuid, text, text, numeric, numeric) to authenticated;
