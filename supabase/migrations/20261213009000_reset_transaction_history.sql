create function public.reset_user_transactions(p_expected_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  transaction_count integer;
  quick_count integer;
  reversal record;
  available numeric;
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id then
    raise exception 'Your session changed. Sign in and try again.';
  end if;

  lock table public.document_imports in share row exclusive mode;
  if exists (
    select 1 from public.document_imports
    where user_id = owner_id and document_kind = 'bank' and status = 'processing'
  ) then
    raise exception 'A bank statement import is in progress. Finish or retry it before deleting transactions.';
  end if;

  perform 1 from public.bank_transactions where user_id = owner_id for update;
  perform 1 from public.quick_transactions where user_id = owner_id for update;

  for reversal in
    select investment_account_id as id, sum(amount) as amount from public.bank_transactions
    where user_id = owner_id and investment_account_id is not null
    group by investment_account_id order by investment_account_id
  loop
    select balance into available from public.financial_accounts
      where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse an investment contribution because its balance is too low. Review the investment first.';
    end if;
  end loop;

  for reversal in
    select investment_retirement_account_id as id, sum(amount) as amount from public.bank_transactions
    where user_id = owner_id and investment_retirement_account_id is not null
    group by investment_retirement_account_id order by investment_retirement_account_id
  loop
    select balance into available from public.retirement_accounts
      where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse a retirement contribution because its balance is too low. Review the retirement account first.';
    end if;
  end loop;

  for reversal in
    select liability_id as id, sum(principal_repaid) as amount from public.bank_transactions
    where user_id = owner_id and liability_id is not null
    group by liability_id order by liability_id
  loop
    select original_loan_amount - outstanding_principal into available from public.liabilities
      where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse an EMI because the loan balance was changed. Review the liability first.';
    end if;
  end loop;

  select count(*) into transaction_count from public.bank_transactions where user_id = owner_id;
  select count(*) into quick_count from public.quick_transactions where user_id = owner_id;
  delete from public.bank_transactions where user_id = owner_id;
  delete from public.quick_transactions where user_id = owner_id;
  delete from public.document_imports where user_id = owner_id and document_kind = 'bank';
  delete from public.monthly_cashflow where user_id = owner_id;
  delete from public.monthly_net_worth_snapshots where user_id = owner_id;
  delete from public.financial_health_snapshots where user_id = owner_id;
  return transaction_count + quick_count;
end;
$$;

revoke all on function public.reset_user_transactions(uuid) from public, anon;
grant execute on function public.reset_user_transactions(uuid) to authenticated;
