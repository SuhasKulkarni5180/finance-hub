alter table public.bank_transactions
  add column investment_holding_id uuid,
  add constraint bank_transactions_user_investment_holding_fkey
    foreign key (user_id, investment_holding_id)
    references public.investment_holdings (user_id, id)
    on delete set null (investment_holding_id);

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
                )
              )
            )
          )
        )
      )
    ),
  drop constraint bank_transactions_single_transfer_target_check,
  add constraint bank_transactions_single_transfer_target_check
    check (
      (liability_id is null or (investment_account_id is null and investment_holding_id is null))
      and (investment_account_id is null or investment_holding_id is null)
    );

create index bank_transactions_user_investment_holding_idx
  on public.bank_transactions (user_id, investment_holding_id)
  where investment_holding_id is not null;

create function public.prepare_bank_transaction_investment_holding()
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
    raise exception 'Only unlinked debit transactions can be assigned to a mutual fund holding.'
      using errcode = '23514';
  end if;

  select holding.holding_type
    into investment_holding_type
    from public.investment_holdings holding
    where holding.id = new.investment_holding_id
      and holding.user_id = new.user_id;
  if not found or investment_holding_type <> 'mutual_fund' then
    raise exception 'Choose a mutual fund holding owned by this user.'
      using errcode = '23514';
  end if;

  new.category := null;
  new.principal_repaid := 0;
  return new;
end;
$$;

-- Runs after the legacy trigger so it can clear its default Ignore category.
create trigger bank_transactions_prepare_liability_payment_mutual_fund
  before insert or update on public.bank_transactions
  for each row execute procedure public.prepare_bank_transaction_investment_holding();
