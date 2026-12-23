alter table public.investment_holdings
  add column provider_holding_id text;

create unique index investment_holdings_user_provider_id_idx
  on public.investment_holdings (user_id, provider_holding_id);

create unique index financial_accounts_zerodha_user_id_idx
  on public.financial_accounts (user_id)
  where provider = 'zerodha';

create table public.zerodha_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  mode text not null check (mode in ('mock', 'live')),
  broker_user_id text,
  user_name text,
  email text,
  encrypted_access_token text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (mode = 'mock' and encrypted_access_token is null)
    or (mode = 'live' and encrypted_access_token is not null)
  )
);

create table public.zerodha_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index zerodha_oauth_states_expires_at_idx
  on public.zerodha_oauth_states (expires_at);

create trigger zerodha_connections_set_updated_at
  before update on public.zerodha_connections
  for each row execute procedure public.set_updated_at();

alter table public.zerodha_connections enable row level security;
alter table public.zerodha_oauth_states enable row level security;

revoke all on public.zerodha_connections, public.zerodha_oauth_states
  from anon, authenticated, public;
grant all on public.zerodha_connections, public.zerodha_oauth_states
  to service_role;
