alter table public.bank_transactions
  add column investment_retirement_account_id uuid,
  add constraint bank_transactions_user_investment_retirement_account_fkey
    foreign key (user_id, investment_retirement_account_id)
    references public.retirement_accounts (user_id, id)
    on delete set null (investment_retirement_account_id);

alter table public.bank_transactions
  drop constraint bank_transactions_category_check,
  add constraint bank_transactions_category_check
    check (
      (
        direction = 'credit'
        and protection_category is null
        and liability_id is null
        and investment_account_id is null
        and investment_holding_id is null
        and investment_retirement_account_id is null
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
            and investment_holding_id is null
            and investment_retirement_account_id is null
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
                and (
                  liability_id is not null
                  or investment_account_id is not null
                  or investment_holding_id is not null
                  or investment_retirement_account_id is not null
                )
              )
            )
          )
        )
      )
    ),
  drop constraint bank_transactions_single_transfer_target_check,
  add constraint bank_transactions_single_transfer_target_check
    check (num_nonnulls(
      liability_id,
      investment_account_id,
      investment_holding_id,
      investment_retirement_account_id
    ) <= 1);

create index bank_transactions_user_investment_retirement_account_idx
  on public.bank_transactions (user_id, investment_retirement_account_id)
  where investment_retirement_account_id is not null;

create function public.prepare_bank_transaction_retirement_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.investment_retirement_account_id is null then
    return new;
  end if;

  if new.direction <> 'debit'
    or new.protection_category is not null
    or new.liability_id is not null
    or new.investment_account_id is not null
    or new.investment_holding_id is not null then
    raise exception 'Only unlinked debit transactions can be assigned to a retirement account.'
      using errcode = '23514';
  end if;

  if not exists (
    select 1
      from public.retirement_accounts account
      where account.id = new.investment_retirement_account_id
        and account.user_id = new.user_id
  ) then
    raise exception 'Choose a retirement account owned by this user.'
      using errcode = '23503';
  end if;

  new.category := null;
  new.principal_repaid := 0;
  return new;
end;
$$;

create trigger bank_transactions_prepare_liability_payment_retirement
  before insert or update on public.bank_transactions
  for each row execute procedure public.prepare_bank_transaction_retirement_contribution();

create function public.apply_bank_transaction_retirement_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.investment_retirement_account_id is not null then
      update public.retirement_accounts
        set balance = greatest(0, balance - old.amount)
        where id = old.investment_retirement_account_id and user_id = old.user_id;
    end if;
    return null;
  elsif tg_op = 'UPDATE' then
    if old.investment_retirement_account_id is not null and (
      old.investment_retirement_account_id is distinct from new.investment_retirement_account_id
      or old.amount is distinct from new.amount
    ) then
      update public.retirement_accounts
        set balance = greatest(0, balance - old.amount)
        where id = old.investment_retirement_account_id and user_id = old.user_id;
    end if;

    if new.investment_retirement_account_id is not null and (
      old.investment_retirement_account_id is distinct from new.investment_retirement_account_id
      or old.amount is distinct from new.amount
    ) then
      update public.retirement_accounts
        set balance = balance + new.amount
        where id = new.investment_retirement_account_id and user_id = new.user_id;
    end if;
  elsif tg_op = 'INSERT' and new.investment_retirement_account_id is not null then
    update public.retirement_accounts
      set balance = balance + new.amount
      where id = new.investment_retirement_account_id and user_id = new.user_id;
  end if;

  return null;
end;
$$;

create trigger bank_transactions_apply_retirement_contribution
  after insert or update or delete on public.bank_transactions
  for each row execute procedure public.apply_bank_transaction_retirement_contribution();
