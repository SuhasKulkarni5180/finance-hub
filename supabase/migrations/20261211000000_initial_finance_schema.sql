create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  account_type text not null check (account_type in ('bank', 'savings_account', 'current_account', 'rd', 'fd', 'brokerage', 'epf', 'nps', 'other')),
  balance_type text not null default 'asset' check (balance_type in ('asset', 'liability')),
  balance numeric(18, 2) not null default 0 check (balance >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  provider text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  category text,
  target_amount numeric(18, 2) not null check (target_amount > 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  target_date date,
  status text not null default 'active' check (status in ('active', 'paused', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.investment_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  financial_account_id uuid,
  symbol text not null,
  name text not null,
  exchange text,
  quantity numeric(24, 8) not null default 0 check (quantity >= 0),
  average_price numeric(18, 4) not null default 0 check (average_price >= 0),
  current_price numeric(18, 4) check (current_price is null or current_price >= 0),
  holding_type text not null default 'equity' check (holding_type in ('equity', 'mutual_fund')),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  source text not null default 'manual' check (source in ('manual', 'zerodha')),
  as_of timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, financial_account_id)
    references public.financial_accounts (user_id, id)
    on delete cascade
);

create table public.retirement_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_type text not null check (account_type in ('epf', 'nps')),
  name text not null,
  balance numeric(18, 2) not null default 0 check (balance >= 0),
  monthly_contribution numeric(18, 2) not null default 0 check (monthly_contribution >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  as_of date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.monthly_cashflow (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null check (extract(day from period_start) = 1),
  income numeric(18, 2) not null default 0 check (income >= 0),
  expenses numeric(18, 2) not null default 0 check (expenses >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, period_start)
);

create index financial_accounts_user_id_idx on public.financial_accounts (user_id);
create index financial_goals_user_id_idx on public.financial_goals (user_id);
create index investment_holdings_user_id_idx on public.investment_holdings (user_id);
create index retirement_accounts_user_id_idx on public.retirement_accounts (user_id);
create index monthly_cashflow_user_id_period_start_idx on public.monthly_cashflow (user_id, period_start desc);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute procedure public.set_updated_at();
create trigger financial_accounts_set_updated_at before update on public.financial_accounts
  for each row execute procedure public.set_updated_at();
create trigger financial_goals_set_updated_at before update on public.financial_goals
  for each row execute procedure public.set_updated_at();
create trigger investment_holdings_set_updated_at before update on public.investment_holdings
  for each row execute procedure public.set_updated_at();
create trigger retirement_accounts_set_updated_at before update on public.retirement_accounts
  for each row execute procedure public.set_updated_at();
create trigger monthly_cashflow_set_updated_at before update on public.monthly_cashflow
  for each row execute procedure public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.financial_accounts enable row level security;
alter table public.financial_goals enable row level security;
alter table public.investment_holdings enable row level security;
alter table public.retirement_accounts enable row level security;
alter table public.monthly_cashflow enable row level security;

create policy "Users can view their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Users can manage their own financial accounts"
  on public.financial_accounts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own financial goals"
  on public.financial_goals for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own investment holdings"
  on public.investment_holdings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own retirement accounts"
  on public.retirement_accounts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users can manage their own monthly cashflow"
  on public.monthly_cashflow for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on
  public.profiles,
  public.financial_accounts,
  public.financial_goals,
  public.investment_holdings,
  public.retirement_accounts,
  public.monthly_cashflow
from anon, public;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on
  public.financial_accounts,
  public.financial_goals,
  public.investment_holdings,
  public.retirement_accounts,
  public.monthly_cashflow
to authenticated;
