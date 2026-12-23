alter table public.financial_goals
  drop column if exists current_amount,
  add constraint financial_goals_user_id_id_key unique (user_id, id);

alter table public.financial_accounts
  drop constraint if exists financial_accounts_account_type_check,
  add constraint financial_accounts_account_type_check
    check (account_type in ('bank', 'savings_account', 'current_account', 'rd', 'fd', 'brokerage', 'epf', 'nps', 'other'));

alter table public.investment_holdings
  add column if not exists holding_type text not null default 'equity'
    check (holding_type in ('equity', 'mutual_fund')),
  add constraint investment_holdings_user_id_id_key unique (user_id, id);

alter table public.retirement_accounts
  add constraint retirement_accounts_user_id_id_key unique (user_id, id);

create table public.goal_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  asset_type text not null check (
    asset_type in ('savings_account', 'current_account', 'rd', 'fd', 'mutual_fund', 'zerodha_holding', 'epf', 'nps')
  ),
  financial_account_id uuid,
  investment_holding_id uuid,
  retirement_account_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, financial_account_id),
  unique (user_id, investment_holding_id),
  unique (user_id, retirement_account_id),
  foreign key (user_id, financial_account_id)
    references public.financial_accounts (user_id, id) on delete cascade,
  foreign key (user_id, investment_holding_id)
    references public.investment_holdings (user_id, id) on delete cascade,
  foreign key (user_id, retirement_account_id)
    references public.retirement_accounts (user_id, id) on delete cascade,
  check (
    (asset_type in ('savings_account', 'current_account', 'rd', 'fd', 'epf', 'nps')
      and financial_account_id is not null
      and investment_holding_id is null
      and retirement_account_id is null)
    or (asset_type in ('mutual_fund', 'zerodha_holding')
      and financial_account_id is null
      and investment_holding_id is not null
      and retirement_account_id is null)
    or (asset_type in ('epf', 'nps')
      and financial_account_id is null
      and investment_holding_id is null
      and retirement_account_id is not null)
  )
);

create table public.asset_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid not null,
  goal_asset_id uuid not null,
  allocation_percent numeric(5, 2) not null check (allocation_percent > 0 and allocation_percent <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, goal_id, goal_asset_id),
  foreign key (user_id, goal_id)
    references public.financial_goals (user_id, id) on delete cascade,
  foreign key (user_id, goal_asset_id)
    references public.goal_assets (user_id, id) on delete cascade
);

create table public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid not null,
  amount numeric(18, 2) not null check (amount > 0),
  contributed_on date not null default current_date,
  note text check (note is null or char_length(note) <= 240),
  created_at timestamptz not null default now(),
  foreign key (user_id, goal_id)
    references public.financial_goals (user_id, id) on delete cascade
);

create index goal_assets_user_id_idx on public.goal_assets (user_id);
create index asset_allocations_user_goal_idx on public.asset_allocations (user_id, goal_id);
create index asset_allocations_user_asset_idx on public.asset_allocations (user_id, goal_asset_id);
create index goal_contributions_user_goal_date_idx
  on public.goal_contributions (user_id, goal_id, contributed_on desc);

create trigger goal_assets_set_updated_at
  before update on public.goal_assets
  for each row execute procedure public.set_updated_at();

create trigger asset_allocations_set_updated_at
  before update on public.asset_allocations
  for each row execute procedure public.set_updated_at();

create function public.validate_goal_asset_source()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  account_type text;
  account_balance_type text;
  holding_source text;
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
    select ih.source, ih.holding_type
      into holding_source, holding_type
      from public.investment_holdings ih
      where ih.id = new.investment_holding_id and ih.user_id = new.user_id;
    if not found
      or (new.asset_type = 'zerodha_holding' and holding_source <> 'zerodha')
      or (new.asset_type = 'mutual_fund' and (holding_source = 'zerodha' or holding_type <> 'mutual_fund')) then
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

create trigger goal_assets_validate_source
  before insert or update on public.goal_assets
  for each row execute procedure public.validate_goal_asset_source();

create function public.sync_financial_account_goal_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.account_type in ('savings_account', 'current_account', 'rd', 'fd', 'epf', 'nps')
    and new.balance_type = 'asset' then
    insert into public.goal_assets (user_id, asset_type, financial_account_id)
    values (new.user_id, new.account_type, new.id)
    on conflict (user_id, financial_account_id)
    do update set asset_type = excluded.asset_type;
  else
    delete from public.goal_assets
      where user_id = new.user_id and financial_account_id = new.id;
  end if;
  return new;
end;
$$;

create trigger financial_accounts_sync_goal_asset
  after insert or update of account_type, balance_type on public.financial_accounts
  for each row execute procedure public.sync_financial_account_goal_asset();

create function public.sync_investment_holding_goal_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  asset_kind text;
begin
  if new.source = 'zerodha' then
    asset_kind := 'zerodha_holding';
  elsif new.holding_type = 'mutual_fund' then
    asset_kind := 'mutual_fund';
  else
    delete from public.goal_assets
      where user_id = new.user_id and investment_holding_id = new.id;
    return new;
  end if;

  insert into public.goal_assets (user_id, asset_type, investment_holding_id)
  values (new.user_id, asset_kind, new.id)
  on conflict (user_id, investment_holding_id)
  do update set asset_type = excluded.asset_type;
  return new;
end;
$$;

create trigger investment_holdings_sync_goal_asset
  after insert or update of source, holding_type on public.investment_holdings
  for each row execute procedure public.sync_investment_holding_goal_asset();

create function public.sync_retirement_account_goal_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.goal_assets (user_id, asset_type, retirement_account_id)
  values (new.user_id, new.account_type, new.id)
  on conflict (user_id, retirement_account_id)
  do update set asset_type = excluded.asset_type;
  return new;
end;
$$;

create trigger retirement_accounts_sync_goal_asset
  after insert or update of account_type on public.retirement_accounts
  for each row execute procedure public.sync_retirement_account_goal_asset();

insert into public.goal_assets (user_id, asset_type, financial_account_id)
select user_id, account_type, id
from public.financial_accounts
where account_type in ('savings_account', 'current_account', 'rd', 'fd', 'epf', 'nps')
  and balance_type = 'asset'
on conflict (user_id, financial_account_id) do nothing;

insert into public.goal_assets (user_id, asset_type, investment_holding_id)
select user_id, case when source = 'zerodha' then 'zerodha_holding' else 'mutual_fund' end, id
from public.investment_holdings
where source = 'zerodha' or holding_type = 'mutual_fund'
on conflict (user_id, investment_holding_id) do nothing;

insert into public.goal_assets (user_id, asset_type, retirement_account_id)
select user_id, account_type, id
from public.retirement_accounts
on conflict (user_id, retirement_account_id) do nothing;

create function public.enforce_asset_allocation_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  already_allocated numeric(7, 2);
begin
  perform 1
    from public.goal_assets ga
    where ga.id = new.goal_asset_id and ga.user_id = new.user_id
    for update;
  if not found then
    raise exception 'Goal asset was not found for this user.'
      using errcode = '23503';
  end if;

  select coalesce(sum(aa.allocation_percent), 0)
    into already_allocated
    from public.asset_allocations aa
    where aa.user_id = new.user_id
      and aa.goal_asset_id = new.goal_asset_id
      and aa.id is distinct from new.id;

  if already_allocated + new.allocation_percent > 100 then
    raise exception 'Total allocations for an asset cannot exceed 100 percent.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger asset_allocations_enforce_total
  before insert or update on public.asset_allocations
  for each row execute procedure public.enforce_asset_allocation_limit();

create view public.goal_asset_values
with (security_invoker = true)
as
select
  ga.id,
  ga.user_id,
  ga.asset_type,
  ga.financial_account_id,
  ga.investment_holding_id,
  ga.retirement_account_id,
  coalesce(fa.name, ih.name, ra.name) as asset_name,
  coalesce(fa.currency, ih.currency, ra.currency) as currency,
  case
    when fa.id is not null then fa.balance
    when ih.id is not null then ih.quantity * coalesce(ih.current_price, ih.average_price)
    when ra.id is not null then ra.balance
    else 0
  end as current_value
from public.goal_assets ga
left join public.financial_accounts fa
  on fa.id = ga.financial_account_id and fa.user_id = ga.user_id
left join public.investment_holdings ih
  on ih.id = ga.investment_holding_id and ih.user_id = ga.user_id
left join public.retirement_accounts ra
  on ra.id = ga.retirement_account_id and ra.user_id = ga.user_id;

create function public.save_financial_goal_with_allocations(
  p_goal_id uuid,
  p_name text,
  p_category text,
  p_target_amount numeric,
  p_target_date date,
  p_status text,
  p_allocations jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved_goal_id uuid;
  allocation jsonb;
begin
  if owner_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception 'Goal allocations must be a JSON array.' using errcode = '22023';
  end if;

  if p_goal_id is null then
    insert into public.financial_goals (user_id, name, category, target_amount, target_date, status)
    values (owner_id, trim(p_name), p_category, p_target_amount, p_target_date, p_status)
    returning id into saved_goal_id;
  else
    update public.financial_goals
      set name = trim(p_name),
          category = p_category,
          target_amount = p_target_amount,
          target_date = p_target_date,
          status = p_status
      where id = p_goal_id and user_id = owner_id
      returning id into saved_goal_id;
    if saved_goal_id is null then
      raise exception 'Goal was not found for this user.' using errcode = 'P0002';
    end if;
  end if;

  delete from public.asset_allocations aa
    where aa.user_id = owner_id
      and aa.goal_id = saved_goal_id
      and not exists (
        select 1
        from jsonb_array_elements(p_allocations) as selected(value)
        where selected.value ->> 'goal_asset_id' = aa.goal_asset_id::text
      );

  for allocation in select value from jsonb_array_elements(p_allocations)
  loop
    insert into public.asset_allocations (user_id, goal_id, goal_asset_id, allocation_percent)
    values (
      owner_id,
      saved_goal_id,
      (allocation ->> 'goal_asset_id')::uuid,
      (allocation ->> 'allocation_percent')::numeric
    )
    on conflict (user_id, goal_id, goal_asset_id)
    do update set allocation_percent = excluded.allocation_percent;
  end loop;

  return saved_goal_id;
end;
$$;

alter table public.goal_assets enable row level security;
alter table public.asset_allocations enable row level security;
alter table public.goal_contributions enable row level security;

create policy "Users can manage their own goal assets"
  on public.goal_assets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own asset allocations"
  on public.asset_allocations for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own goal contributions"
  on public.goal_contributions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.goal_assets, public.asset_allocations, public.goal_contributions
  from anon, public;
grant select, insert, update, delete
  on public.goal_assets, public.asset_allocations, public.goal_contributions
  to authenticated;
grant select on public.goal_asset_values to authenticated;

revoke all on function public.save_financial_goal_with_allocations(uuid, text, text, numeric, date, text, jsonb)
  from public, anon;
grant execute on function public.save_financial_goal_with_allocations(uuid, text, text, numeric, date, text, jsonb)
  to authenticated;
