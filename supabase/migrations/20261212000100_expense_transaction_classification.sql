alter table public.bank_transactions
  add column transaction_classification text;

update public.bank_transactions
set transaction_classification = case
  when liability_id is not null then 'emi'
  when investment_account_id is not null
    or investment_holding_id is not null
    or investment_retirement_account_id is not null then 'investment'
  when protection_category is not null then 'expense'
  when category = 'ignore' then 'irrelevant'
  when direction = 'credit' then 'income'
  else 'expense'
end;

alter table public.bank_transactions
  alter column transaction_classification set not null,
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
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
        and (
          (protection_category is not null and category is null)
          or (
            protection_category is null
            and category in (
              'rent', 'groceries', 'personal_expenses', 'fuel',
              'entertainment', 'eating_out', 'trips', 'ignore'
            )
          )
        )
      )
      or (
        transaction_classification = 'emi'
        and direction = 'debit'
        and category is null
        and protection_category is null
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
        and liability_id is null
        and num_nonnulls(
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 1
      )
    );

create function public.prepare_bank_transaction_classification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.liability_id is not null then
    new.transaction_classification := 'emi';
  elsif new.investment_account_id is not null
    or new.investment_holding_id is not null
    or new.investment_retirement_account_id is not null then
    new.transaction_classification := 'investment';
  elsif new.protection_category is not null then
    new.transaction_classification := 'expense';
  elsif tg_op = 'UPDATE' and new.category is distinct from old.category and new.category <> 'ignore' then
    new.transaction_classification := case
      when new.direction = 'credit' then 'income'
      else 'expense'
    end;
  elsif new.transaction_classification = 'irrelevant' then
    new.category := 'ignore';
  elsif new.transaction_classification = 'income' then
    new.category := null;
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
  elsif new.transaction_classification is null then
    new.transaction_classification := case
      when new.direction = 'credit' and new.category = 'ignore' then 'irrelevant'
      when new.direction = 'credit' then 'income'
      when new.category = 'ignore' then 'irrelevant'
      else 'expense'
    end;
  end if;
  return new;
end;
$$;

create trigger bank_transactions_prepare_classification
  before insert or update on public.bank_transactions
  for each row execute procedure public.prepare_bank_transaction_classification();

create or replace function public.prepare_bank_transaction_investment_holding()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  investment_holding_type text;
begin
  if new.investment_holding_id is null then
    return new;
  end if;

  if new.direction <> 'debit'
    or new.protection_category is not null
    or new.liability_id is not null
    or new.investment_account_id is not null then
    raise exception 'Only unlinked debit transactions can be assigned to an investment holding.'
      using errcode = '23514';
  end if;

  select holding.holding_type
    into investment_holding_type
    from public.investment_holdings holding
    where holding.id = new.investment_holding_id
      and holding.user_id = new.user_id;
  if not found or investment_holding_type not in ('mutual_fund', 'equity') then
    raise exception 'Choose a mutual fund or stock holding owned by this user.'
      using errcode = '23514';
  end if;

  new.category := null;
  new.principal_repaid := 0;
  return new;
end;
$$;
