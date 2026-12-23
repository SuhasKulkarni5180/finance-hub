create table public.financial_health_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  personal_health_per_person numeric(18, 2) check (personal_health_per_person >= 0),
  corporate_health_per_person numeric(18, 2) check (corporate_health_per_person >= 0),
  has_life_insurance boolean,
  owns_car boolean,
  owns_bike boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.financial_health_snapshots (
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null check (extract(day from period_start) = 1),
  score integer not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);

create trigger financial_health_settings_set_updated_at
  before update on public.financial_health_settings
  for each row execute procedure public.set_updated_at();
create trigger financial_health_snapshots_set_updated_at
  before update on public.financial_health_snapshots
  for each row execute procedure public.set_updated_at();

alter table public.financial_health_settings enable row level security;
alter table public.financial_health_snapshots enable row level security;
create policy "Users can manage their own financial health settings"
  on public.financial_health_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users can manage their own financial health snapshots"
  on public.financial_health_snapshots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.financial_health_settings, public.financial_health_snapshots from anon, public;
grant select, insert, update, delete on public.financial_health_settings, public.financial_health_snapshots to authenticated;
