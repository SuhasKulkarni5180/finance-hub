alter table public.bank_transactions
  add column protection_category text,
  add constraint bank_transactions_protection_category_check
    check (
      protection_category is null
      or protection_category in (
        'health_insurance', 'term_insurance', 'corporate_health_insurance',
        'car_insurance', 'bike_insurance'
      )
    );

alter table public.bank_transactions
  drop constraint bank_transactions_category_check,
  add constraint bank_transactions_category_check
    check (
      (
        direction = 'credit'
        and protection_category is null
        and (category is null or category = 'ignore')
      )
      or (
        direction = 'debit'
        and (
          (
            protection_category is not null
            and category is null
            and liability_id is null
            and investment_account_id is null
          )
          or (
            protection_category is null
            and (
              category in (
                'rent', 'groceries', 'personal_expenses', 'fuel',
                'entertainment', 'eating_out', 'trips', 'ignore'
              )
              or (
                category is null
                and (liability_id is not null or investment_account_id is not null)
              )
            )
          )
        )
      )
    );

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
  if new.protection_category is not null then
    if new.direction <> 'debit'
      or new.liability_id is not null
      or new.investment_account_id is not null then
      raise exception 'Only unlinked debit transactions can be assigned to protection.'
        using errcode = '23514';
    end if;
    new.category := null;
    new.principal_repaid := 0;
    return new;
  end if;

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
