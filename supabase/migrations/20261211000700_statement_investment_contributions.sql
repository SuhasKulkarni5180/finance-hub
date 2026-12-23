alter table public.bank_transactions
  add column investment_account_id uuid,
  add constraint bank_transactions_user_investment_account_fkey
    foreign key (user_id, investment_account_id)
    references public.financial_accounts (user_id, id)
    on delete set null (investment_account_id);

alter table public.bank_transactions
  drop constraint bank_transactions_category_check,
  add constraint bank_transactions_category_check
    check (
      (direction = 'credit' and (category is null or category = 'ignore'))
      or (
        direction = 'debit'
        and (
          category in (
            'rent', 'groceries', 'personal_expenses', 'fuel',
            'entertainment', 'eating_out', 'trips', 'ignore'
          )
          or (category is null and (liability_id is not null or investment_account_id is not null))
        )
      )
    ),
  add constraint bank_transactions_single_transfer_target_check
    check (liability_id is null or investment_account_id is null);

create or replace function public.prepare_bank_transaction_liability_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  available_principal numeric(18, 2);
  scheduled_emi numeric(18, 2);
  annual_rate numeric(7, 4);
  payment_amount numeric(18, 2);
  interest_due numeric(18, 2);
  previous_principal_paid numeric(18, 2) := 0;
  investment_type text;
  investment_balance_type text;
begin
  if new.investment_account_id is not null then
    if new.direction <> 'debit' or new.liability_id is not null then
      raise exception 'Only debit transactions can be assigned to an investment asset.'
        using errcode = '23514';
    end if;

    select investment_account.account_type, investment_account.balance_type
      into investment_type, investment_balance_type
      from public.financial_accounts investment_account
      where investment_account.id = new.investment_account_id
        and investment_account.user_id = new.user_id;
    if not found
      or investment_balance_type <> 'asset'
      or investment_type not in ('savings_account', 'rd', 'fd') then
      raise exception 'Choose a savings, recurring deposit, or fixed deposit asset owned by this user.'
        using errcode = '23514';
    end if;

    new.category := null;
    new.principal_repaid := 0;
    return new;
  end if;

  if new.liability_id is null then
    new.principal_repaid := 0;
    if new.direction = 'debit' and new.category is null then
      new.category := 'ignore';
    end if;
    return new;
  end if;

  if new.direction <> 'debit' then
    raise exception 'Only debit transactions can be assigned to a liability.'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    if old.liability_id = new.liability_id then
      previous_principal_paid := old.principal_repaid;
    end if;
  end if;

  select
    greatest(0, liability.outstanding_principal + previous_principal_paid),
    liability.emi_amount,
    liability.interest_rate
  into available_principal, scheduled_emi, annual_rate
  from public.liabilities liability
  where liability.id = new.liability_id
    and liability.user_id = new.user_id;

  if not found then
    raise exception 'The selected liability was not found for this user.'
      using errcode = '23503';
  end if;

  payment_amount := new.amount;
  if scheduled_emi > 0 then
    payment_amount := least(new.amount, scheduled_emi);
  end if;
  interest_due := round(available_principal * annual_rate / 1200, 2);
  new.principal_repaid := least(
    available_principal,
    greatest(0, payment_amount - interest_due)
  );
  new.category := null;
  return new;
end;
$$;

create function public.apply_bank_transaction_investment_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.investment_account_id is not null then
      update public.financial_accounts
        set balance = greatest(0, balance - old.amount)
        where id = old.investment_account_id and user_id = old.user_id;
    end if;
    return null;
  elsif tg_op = 'UPDATE' then
    if old.investment_account_id is not null and (
      old.investment_account_id is distinct from new.investment_account_id
      or old.amount is distinct from new.amount
    ) then
      update public.financial_accounts
        set balance = greatest(0, balance - old.amount)
        where id = old.investment_account_id and user_id = old.user_id;
    end if;

    if new.investment_account_id is not null and (
      old.investment_account_id is distinct from new.investment_account_id
      or old.amount is distinct from new.amount
    ) then
      update public.financial_accounts
        set balance = balance + new.amount
        where id = new.investment_account_id and user_id = new.user_id;
    end if;
  elsif tg_op = 'INSERT' and new.investment_account_id is not null then
    update public.financial_accounts
      set balance = balance + new.amount
      where id = new.investment_account_id and user_id = new.user_id;
  end if;

  return null;
end;
$$;

create trigger bank_transactions_apply_investment_contribution
  after insert or update or delete on public.bank_transactions
  for each row execute procedure public.apply_bank_transaction_investment_contribution();
