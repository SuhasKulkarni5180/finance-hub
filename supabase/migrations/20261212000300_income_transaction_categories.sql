alter table public.bank_transactions
  add column income_category text,
  add constraint bank_transactions_income_category_check
    check (
      income_category is null
      or income_category in (
        'salary', 'bonus', 'savings_account_interest', 'fd_interest',
        'rd_interest', 'dividends', 'mutual_fund_payouts', 'business_income',
        'rental_income', 'gift_received', 'family_transfer', 'refund_received',
        'epf_withdrawal', 'tax_refund'
      )
    );

create or replace function public.prepare_bank_transaction_classification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.liability_id is not null then
    new.transaction_classification := 'emi';
    new.income_category := null;
  elsif new.investment_account_id is not null
    or new.investment_holding_id is not null
    or new.investment_retirement_account_id is not null then
    new.transaction_classification := 'investment';
    new.income_category := null;
  elsif new.protection_category is not null then
    new.transaction_classification := 'protection';
    new.income_category := null;
  elsif tg_op = 'UPDATE' and new.category is distinct from old.category and new.category <> 'ignore' then
    new.transaction_classification := case
      when new.direction = 'credit' then 'income'
      else 'expense'
    end;
    if new.transaction_classification <> 'income' then
      new.income_category := null;
    end if;
  elsif new.transaction_classification = 'irrelevant' then
    new.category := 'ignore';
    new.income_category := null;
  elsif new.transaction_classification = 'income' then
    new.category := null;
  elsif new.transaction_classification = 'expense' then
    new.income_category := null;
  elsif tg_op = 'UPDATE' and (
    (old.transaction_classification = 'emi' and new.liability_id is null)
    or (
      old.transaction_classification = 'investment'
      and num_nonnulls(
        new.investment_account_id,
        new.investment_holding_id,
        new.investment_retirement_account_id
      ) = 0
    )
  ) then
    new.transaction_classification := 'irrelevant';
    new.category := 'ignore';
    new.income_category := null;
  elsif new.transaction_classification is null then
    new.transaction_classification := case
      when new.direction = 'credit' and new.category = 'ignore' then 'irrelevant'
      when new.direction = 'credit' then 'income'
      when new.category = 'ignore' then 'irrelevant'
      else 'expense'
    end;
    if new.transaction_classification <> 'income' then
      new.income_category := null;
    end if;
  else
    new.income_category := null;
  end if;
  return new;
end;
$$;

alter table public.bank_transactions
  drop constraint bank_transactions_transaction_classification_check,
  add constraint bank_transactions_transaction_classification_check
    check (
      (
        transaction_classification = 'income'
        and direction = 'credit'
        and category is null
        and protection_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'irrelevant'
        and category = 'ignore'
        and protection_category is null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'expense'
        and direction = 'debit'
        and protection_category is null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
        and category in (
          'rent', 'groceries', 'personal_expenses', 'fuel',
          'entertainment', 'eating_out', 'trips', 'ignore'
        )
      )
      or (
        transaction_classification = 'protection'
        and direction = 'debit'
        and category is null
        and protection_category is not null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'emi'
        and direction = 'debit'
        and category is null
        and protection_category is null
        and income_category is null
        and liability_id is not null
        and num_nonnulls(
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'investment'
        and direction = 'debit'
        and category is null
        and protection_category is null
        and income_category is null
        and liability_id is null
        and num_nonnulls(
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 1
      )
    );
