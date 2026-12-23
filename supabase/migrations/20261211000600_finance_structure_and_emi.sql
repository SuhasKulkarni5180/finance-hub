create table public.protection_policies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in (
    'health_insurance', 'term_insurance', 'corporate_health_insurance',
    'car_insurance', 'bike_insurance'
  )),
  provider text not null check (char_length(provider) between 1 and 120),
  premium_amount numeric(18, 2) not null check (premium_amount >= 0),
  coverage_amount numeric(18, 2) not null check (coverage_amount >= 0),
  policy_number text check (policy_number is null or char_length(policy_number) <= 120),
  renewal_date date,
  nominee text check (nominee is null or char_length(nominee) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in ('house_loan', 'car_loan', 'phone_emi', 'other_loans')),
  name text not null check (char_length(name) between 1 and 120),
  original_loan_amount numeric(18, 2) not null check (original_loan_amount >= 0),
  outstanding_principal numeric(18, 2) not null check (outstanding_principal >= 0),
  emi_amount numeric(18, 2) not null default 0 check (emi_amount >= 0),
  interest_rate numeric(7, 4) not null default 0 check (interest_rate >= 0 and interest_rate <= 100),
  remaining_tenure_months integer not null default 0 check (remaining_tenure_months >= 0),
  next_due_date date,
  source_financial_account_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, source_financial_account_id),
  check (outstanding_principal <= original_loan_amount),
  foreign key (user_id, source_financial_account_id)
    references public.financial_accounts (user_id, id)
    on delete set null (source_financial_account_id)
);

create index protection_policies_user_renewal_idx
  on public.protection_policies (user_id, renewal_date);
create index liabilities_user_due_date_idx
  on public.liabilities (user_id, next_due_date);

create table public.monthly_net_worth_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null check (extract(day from period_start) = 1),
  assets_total numeric(18, 2) not null check (assets_total >= 0),
  liabilities_total numeric(18, 2) not null check (liabilities_total >= 0),
  net_worth numeric(18, 2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, period_start),
  check (net_worth = assets_total - liabilities_total)
);

create index monthly_net_worth_snapshots_user_period_idx
  on public.monthly_net_worth_snapshots (user_id, period_start desc);

create trigger protection_policies_set_updated_at
  before update on public.protection_policies
  for each row execute procedure public.set_updated_at();
create trigger liabilities_set_updated_at
  before update on public.liabilities
  for each row execute procedure public.set_updated_at();
create trigger monthly_net_worth_snapshots_set_updated_at
  before update on public.monthly_net_worth_snapshots
  for each row execute procedure public.set_updated_at();

alter table public.protection_policies enable row level security;
alter table public.liabilities enable row level security;
alter table public.monthly_net_worth_snapshots enable row level security;

create policy "Users can manage their own protection policies"
  on public.protection_policies for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own liabilities"
  on public.liabilities for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own net worth snapshots"
  on public.monthly_net_worth_snapshots for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.protection_policies, public.liabilities, public.monthly_net_worth_snapshots from anon, public;
grant select, insert, update, delete
  on public.protection_policies, public.liabilities, public.monthly_net_worth_snapshots
  to authenticated;

insert into public.liabilities (
  user_id,
  category,
  name,
  original_loan_amount,
  outstanding_principal,
  source_financial_account_id
)
select
  user_id,
  'other_loans',
  left(name, 120),
  balance,
  balance,
  id
from public.financial_accounts
where balance_type = 'liability'
on conflict (user_id, source_financial_account_id) do nothing;

alter table public.bank_transactions
  drop constraint if exists bank_transactions_category_check,
  alter column category drop not null,
  alter column category set default 'ignore',
  add column liability_id uuid,
  add column principal_repaid numeric(18, 2) not null default 0
    check (principal_repaid >= 0),
  add constraint bank_transactions_user_liability_fkey
    foreign key (user_id, liability_id)
    references public.liabilities (user_id, id)
    on delete set null (liability_id);

update public.bank_transactions
set category = case
  when direction = 'credit' and category in ('refunds', 'transfers', 'investments') then 'ignore'
  when direction = 'credit' then null
  when category = 'groceries' then 'groceries'
  when category = 'dining' then 'eating_out'
  when category = 'housing' then 'rent'
  when category = 'transport' and description ~* '\m(petrol|diesel|fuel|gas station)\M' then 'fuel'
  when category = 'entertainment' then 'entertainment'
  when category = 'travel' then 'trips'
  when category in ('utilities', 'healthcare', 'shopping', 'education', 'fees', 'cash_withdrawal') then 'personal_expenses'
  else 'ignore'
end;

alter table public.bank_transactions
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
          or (category is null and liability_id is not null)
        )
      )
    ),
  add constraint bank_transactions_principal_repaid_amount_check
    check (principal_repaid <= amount);

create function public.prepare_bank_transaction_liability_payment()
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
begin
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

create function public.apply_bank_transaction_liability_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.liability_id is not null then
      update public.liabilities
        set outstanding_principal = least(
          original_loan_amount,
          outstanding_principal + old.principal_repaid
        )
        where id = old.liability_id and user_id = old.user_id;
    end if;
    return null;
  elsif tg_op = 'UPDATE' then
    if old.liability_id is not null and (
      old.liability_id is distinct from new.liability_id
      or old.principal_repaid is distinct from new.principal_repaid
    ) then
      update public.liabilities
        set outstanding_principal = least(
          original_loan_amount,
          outstanding_principal + old.principal_repaid
        )
        where id = old.liability_id and user_id = old.user_id;
    end if;

    if new.liability_id is not null and (
      old.liability_id is distinct from new.liability_id
      or old.principal_repaid is distinct from new.principal_repaid
    ) then
      update public.liabilities
        set outstanding_principal = greatest(0, outstanding_principal - new.principal_repaid)
        where id = new.liability_id and user_id = new.user_id;
    end if;
  elsif tg_op = 'INSERT' and new.liability_id is not null then
    update public.liabilities
      set outstanding_principal = greatest(0, outstanding_principal - new.principal_repaid)
      where id = new.liability_id and user_id = new.user_id;
  end if;

  return null;
end;
$$;

create trigger bank_transactions_prepare_liability_payment
  before insert or update on public.bank_transactions
  for each row execute procedure public.prepare_bank_transaction_liability_payment();
create trigger bank_transactions_apply_liability_payment
  after insert or update or delete on public.bank_transactions
  for each row execute procedure public.apply_bank_transaction_liability_payment();

create function public.assign_bank_transaction_liability(
  p_transaction_id uuid,
  p_liability_id uuid
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  update public.bank_transactions
    set liability_id = p_liability_id
    where id = p_transaction_id and user_id = owner_id;
  if not found then
    raise exception 'Transaction was not found for this user.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.assign_bank_transaction_liability(uuid, uuid) from public, anon;
grant execute on function public.assign_bank_transaction_liability(uuid, uuid) to authenticated;

alter table public.goal_assets
  drop constraint if exists goal_assets_asset_type_check,
  drop constraint if exists goal_assets_check,
  add constraint goal_assets_asset_type_check
    check (asset_type in (
      'savings_account', 'current_account', 'rd', 'fd',
      'mutual_fund', 'stocks', 'epf', 'nps'
    )),
  add constraint goal_assets_source_shape_check
    check (
      (
        asset_type in ('savings_account', 'current_account', 'rd', 'fd')
        and financial_account_id is not null
        and investment_holding_id is null
        and retirement_account_id is null
      )
      or (
        asset_type in ('mutual_fund', 'stocks')
        and financial_account_id is null
        and investment_holding_id is not null
        and retirement_account_id is null
      )
      or (
        asset_type in ('epf', 'nps')
        and (
          (financial_account_id is not null and investment_holding_id is null and retirement_account_id is null)
          or (financial_account_id is null and investment_holding_id is null and retirement_account_id is not null)
        )
      )
    );

create or replace function public.validate_goal_asset_source()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  account_type text;
  account_balance_type text;
  holding_type text;
  retirement_type text;
begin
  if new.financial_account_id is not null then
    select fa.account_type, fa.balance_type
      into account_type, account_balance_type
      from public.financial_accounts fa
      where fa.id = new.financial_account_id and fa.user_id = new.user_id;
    if not found or account_type <> new.asset_type or account_balance_type <> 'asset' then
      raise exception 'Goal asset does not match an eligible financial account.'
        using errcode = '23514';
    end if;
  elsif new.investment_holding_id is not null then
    select ih.holding_type
      into holding_type
      from public.investment_holdings ih
      where ih.id = new.investment_holding_id and ih.user_id = new.user_id;
    if not found
      or (new.asset_type = 'mutual_fund' and holding_type <> 'mutual_fund')
      or (new.asset_type = 'stocks' and holding_type <> 'equity') then
      raise exception 'Goal asset does not match an eligible investment holding.'
        using errcode = '23514';
    end if;
  elsif new.retirement_account_id is not null then
    select ra.account_type
      into retirement_type
      from public.retirement_accounts ra
      where ra.id = new.retirement_account_id and ra.user_id = new.user_id;
    if not found or retirement_type <> new.asset_type then
      raise exception 'Goal asset does not match an eligible retirement account.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.sync_investment_holding_goal_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  asset_kind text;
begin
  asset_kind := case
    when new.holding_type = 'mutual_fund' then 'mutual_fund'
    else 'stocks'
  end;

  insert into public.goal_assets (user_id, asset_type, investment_holding_id)
  values (new.user_id, asset_kind, new.id)
  on conflict (user_id, investment_holding_id)
  do update set asset_type = excluded.asset_type;
  return new;
end;
$$;

update public.goal_assets
  set asset_type = 'stocks'
  where asset_type = 'zerodha_holding';

create function public.save_financial_asset_with_goal(
  p_asset_type text,
  p_asset_id uuid,
  p_asset jsonb,
  p_goal_id uuid,
  p_new_goal jsonb,
  p_keep_goal_allocations boolean default false
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved_asset_id uuid;
  saved_goal_asset_id uuid;
  saved_goal_id uuid := p_goal_id;
  account_type text;
  holding_type text;
  current_balance_type text;
begin
  if owner_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  if p_asset_type is null
    or p_asset_type not in ('savings_account', 'rd', 'fd', 'mutual_fund', 'stocks', 'epf', 'nps') then
    raise exception 'Choose a supported investment type.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_asset) is distinct from 'object' then
    raise exception 'Asset details must be a JSON object.' using errcode = '22023';
  end if;
  if p_goal_id is not null and p_new_goal is not null then
    raise exception 'Select an existing goal or create a new one, not both.' using errcode = '22023';
  end if;

  if p_new_goal is not null then
    insert into public.financial_goals (user_id, name, category, target_amount, target_date)
    values (
      owner_id,
      trim(p_new_goal ->> 'name'),
      nullif(trim(p_new_goal ->> 'category'), ''),
      (p_new_goal ->> 'target_amount')::numeric,
      nullif(p_new_goal ->> 'target_date', '')::date
    )
    returning id into saved_goal_id;
  elsif p_goal_id is not null then
    perform 1 from public.financial_goals
      where id = p_goal_id and user_id = owner_id;
    if not found then
      raise exception 'Goal was not found for this user.' using errcode = 'P0002';
    end if;
  end if;

  if p_asset_type in ('savings_account', 'rd', 'fd') then
    if p_asset_id is null then
      insert into public.financial_accounts (
        user_id, name, account_type, balance_type, balance, currency
      )
      values (
        owner_id,
        trim(p_asset ->> 'name'),
        p_asset_type,
        'asset',
        (p_asset ->> 'current_value')::numeric,
        'INR'
      )
      returning id into saved_asset_id;
    else
      select fa.account_type, fa.balance_type
        into account_type, current_balance_type
        from public.financial_accounts fa
        where fa.id = p_asset_id and fa.user_id = owner_id
        for update;
      if not found or account_type <> p_asset_type or current_balance_type <> 'asset' then
        raise exception 'The selected account cannot be edited as this asset type.'
          using errcode = '23514';
      end if;
      update public.financial_accounts
        set name = trim(p_asset ->> 'name'),
            balance = (p_asset ->> 'current_value')::numeric
        where id = p_asset_id and user_id = owner_id;
      saved_asset_id := p_asset_id;
    end if;
    select ga.id into saved_goal_asset_id from public.goal_assets ga
      where ga.user_id = owner_id and ga.financial_account_id = saved_asset_id;
  elsif p_asset_type in ('mutual_fund', 'stocks') then
    holding_type := case when p_asset_type = 'mutual_fund' then 'mutual_fund' else 'equity' end;
    if p_asset_id is null then
      insert into public.investment_holdings (
        user_id, symbol, name, quantity, average_price, current_price,
        holding_type, currency, source
      )
      values (
        owner_id,
        upper(trim(p_asset ->> 'symbol')),
        trim(p_asset ->> 'name'),
        (p_asset ->> 'quantity')::numeric,
        (p_asset ->> 'average_price')::numeric,
        (p_asset ->> 'current_price')::numeric,
        holding_type,
        'INR',
        'manual'
      )
      returning id into saved_asset_id;
    else
      select ih.source, ih.holding_type
        into account_type, current_balance_type
        from public.investment_holdings ih
        where ih.id = p_asset_id and ih.user_id = owner_id
        for update;
      if not found or current_balance_type <> holding_type or account_type not in ('manual', 'zerodha', 'zerodha_coin') then
        raise exception 'The selected holding cannot be edited as this asset type.'
          using errcode = '23514';
      end if;
      if account_type = 'manual' then
        update public.investment_holdings
          set symbol = upper(trim(p_asset ->> 'symbol')),
              name = trim(p_asset ->> 'name'),
              quantity = (p_asset ->> 'quantity')::numeric,
              average_price = (p_asset ->> 'average_price')::numeric,
              current_price = (p_asset ->> 'current_price')::numeric
          where id = p_asset_id and user_id = owner_id;
      end if;
      saved_asset_id := p_asset_id;
    end if;
    select ga.id into saved_goal_asset_id from public.goal_assets ga
      where ga.user_id = owner_id and ga.investment_holding_id = saved_asset_id;
  else
    if p_asset_id is null then
      insert into public.retirement_accounts (
        user_id, account_type, name, balance, monthly_contribution, currency
      )
      values (
        owner_id,
        p_asset_type,
        trim(p_asset ->> 'name'),
        (p_asset ->> 'current_value')::numeric,
        coalesce(nullif(p_asset ->> 'monthly_contribution', '')::numeric, 0),
        'INR'
      )
      returning id into saved_asset_id;
    else
      select ra.account_type
        into account_type
        from public.retirement_accounts ra
        where ra.id = p_asset_id and ra.user_id = owner_id
        for update;
      if not found or account_type <> p_asset_type then
        raise exception 'The selected retirement account cannot be edited as this asset type.'
          using errcode = '23514';
      end if;
      update public.retirement_accounts
        set name = trim(p_asset ->> 'name'),
            balance = (p_asset ->> 'current_value')::numeric,
            monthly_contribution = coalesce(nullif(p_asset ->> 'monthly_contribution', '')::numeric, 0)
        where id = p_asset_id and user_id = owner_id;
      saved_asset_id := p_asset_id;
    end if;
    select ga.id into saved_goal_asset_id from public.goal_assets ga
      where ga.user_id = owner_id and ga.retirement_account_id = saved_asset_id;
  end if;

  if saved_goal_asset_id is null then
    raise exception 'Could not resolve the saved asset for goal linking.' using errcode = 'P0002';
  end if;

  if p_asset_id is not null and p_keep_goal_allocations then
    return jsonb_build_object('asset_id', saved_asset_id, 'goal_id', saved_goal_id);
  end if;

  delete from public.asset_allocations
    where user_id = owner_id and goal_asset_id = saved_goal_asset_id;
  if saved_goal_id is not null then
    insert into public.asset_allocations (user_id, goal_id, goal_asset_id, allocation_percent)
    values (owner_id, saved_goal_id, saved_goal_asset_id, 100);
  end if;

  return jsonb_build_object('asset_id', saved_asset_id, 'goal_id', saved_goal_id);
end;
$$;

revoke all on function public.save_financial_asset_with_goal(text, uuid, jsonb, uuid, jsonb, boolean)
  from public, anon;
grant execute on function public.save_financial_asset_with_goal(text, uuid, jsonb, uuid, jsonb, boolean)
  to authenticated;
