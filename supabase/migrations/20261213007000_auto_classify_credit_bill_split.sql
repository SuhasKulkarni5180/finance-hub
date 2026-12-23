create or replace function public.guard_credit_bill_split()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent public.bank_transactions%rowtype;
begin
  if tg_op = 'UPDATE' and old.split_parent_id is distinct from new.split_parent_id then
    raise exception 'A split allocation cannot be moved to another payment.';
  end if;
  if new.split_parent_id is not null then
    select * into parent from public.bank_transactions
      where user_id = new.user_id and id = new.split_parent_id for update;
    if not found or parent.split_parent_id is not null or parent.direction <> 'debit'
      or parent.category is distinct from 'ignore'
      or parent.transaction_classification not in ('irrelevant', 'expense')
      or not public.is_credit_bill_description(parent.description)
      or new.direction <> 'debit' or new.transaction_date <> parent.transaction_date
      or new.category = 'ignore'
      or new.transaction_classification not in ('expense', 'emi', 'investment', 'protection')
      or new.account_label <> parent.account_label
      or new.financial_account_id is distinct from parent.financial_account_id
      or exists (select 1 from public.quick_transactions quick
        where quick.user_id = parent.user_id and quick.statement_transaction_id = parent.id) then
      raise exception 'Split allocations must belong to an ignored credit-card bill payment.';
    end if;
  elsif tg_op = 'UPDATE' and exists (
    select 1 from public.bank_transactions child
    where child.user_id = old.user_id and child.split_parent_id = old.id
  ) and (new.amount is distinct from old.amount or new.transaction_date is distinct from old.transaction_date
    or new.account_label is distinct from old.account_label
    or new.financial_account_id is distinct from old.financial_account_id
    or new.description is distinct from old.description or new.direction is distinct from old.direction
    or new.category is distinct from old.category
    or (new.transaction_classification is distinct from old.transaction_classification
      and not (old.transaction_classification = 'expense' and old.category = 'ignore'
        and new.transaction_classification = 'irrelevant' and new.category = 'ignore'))) then
    raise exception 'Edit or remove the bill split before changing its original transaction.';
  end if;
  return new;
end;
$$;

create function public.save_credit_bill_split_auto(p_transaction_id uuid, p_allocations jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  parent public.bank_transactions%rowtype;
  available numeric;
begin
  if owner_id is null then raise exception 'Authentication is required.'; end if;
  select * into parent from public.bank_transactions
    where user_id = owner_id and id = p_transaction_id for update;
  if not found or parent.split_parent_id is not null or parent.direction <> 'debit'
    or not public.is_credit_bill_description(parent.description) then
    raise exception 'Choose a credit-card bill payment.';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception 'Enter valid split allocations.';
  end if;
  if exists (select 1 from public.quick_transactions
    where user_id = owner_id and statement_transaction_id = parent.id) then
    raise exception 'Unlink the Quick Add match before splitting this payment.';
  end if;
  if jsonb_array_length(p_allocations) > 0 then
    if parent.investment_account_id is not null then
      select balance into available from public.financial_accounts
        where user_id = owner_id and id = parent.investment_account_id for update;
      if not found or available < parent.amount then
        raise exception 'Cannot reverse the original investment because its account balance is too low. Review the account first.';
      end if;
    end if;
    if parent.investment_retirement_account_id is not null then
      select balance into available from public.retirement_accounts
        where user_id = owner_id and id = parent.investment_retirement_account_id for update;
      if not found or available < parent.amount then
        raise exception 'Cannot reverse the original retirement allocation because its account balance is too low. Review the account first.';
      end if;
    end if;
    if parent.liability_id is not null then
      select original_loan_amount - outstanding_principal into available from public.liabilities
        where user_id = owner_id and id = parent.liability_id for update;
      if not found or available < parent.principal_repaid then
        raise exception 'Cannot reverse the original EMI because the liability balance was changed. Review the liability first.';
      end if;
    end if;
    if parent.transaction_classification is distinct from 'irrelevant'
      or parent.category is distinct from 'ignore' then
      update public.bank_transactions set category = 'ignore', transaction_classification = 'irrelevant',
        protection_category = null, liability_id = null, investment_account_id = null,
        investment_holding_id = null, investment_retirement_account_id = null, income_category = null
      where user_id = owner_id and id = parent.id;
    end if;
  end if;
  perform public.save_credit_bill_split(p_transaction_id, p_allocations);
end;
$$;

revoke all on function public.save_credit_bill_split_auto(uuid, jsonb) from public, anon;
grant execute on function public.save_credit_bill_split_auto(uuid, jsonb) to authenticated;
