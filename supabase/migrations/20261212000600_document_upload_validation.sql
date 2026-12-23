create table public.document_account_bindings (
  user_id uuid not null references auth.users (id) on delete cascade,
  account_key text not null check (char_length(account_key) between 1 and 140),
  institution text not null check (char_length(institution) between 1 and 80),
  account_suffix text not null check (account_suffix ~ '^[A-Z0-9]{4}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, account_key)
);

create table public.document_imports (
  user_id uuid not null references auth.users (id) on delete cascade,
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  document_kind text not null check (document_kind in ('bank', 'epf')),
  account_key text not null check (char_length(account_key) between 1 and 140),
  status text not null check (status in ('processing', 'completed', 'failed')),
  claim_token uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, file_hash)
);

create trigger document_imports_set_updated_at
  before update on public.document_imports
  for each row execute procedure public.set_updated_at();

alter table public.document_account_bindings enable row level security;
alter table public.document_imports enable row level security;

create policy "Users manage their own document account bindings"
  on public.document_account_bindings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users manage their own document imports"
  on public.document_imports for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.document_account_bindings, public.document_imports from anon, public;
grant select, insert, delete on public.document_account_bindings to authenticated;
grant select, insert, update on public.document_imports to authenticated;

create function public.save_document_asset_with_goal(
  p_expected_user_id uuid,
  p_asset_type text,
  p_asset_id uuid,
  p_asset jsonb,
  p_goal_id uuid,
  p_new_goal jsonb,
  p_keep_goal_allocations boolean
)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_user_id then
    raise exception 'Your session changed during document import. Sign in again.'
      using errcode = '28000';
  end if;
  return public.save_financial_asset_with_goal(
    p_asset_type, p_asset_id, p_asset, p_goal_id, p_new_goal, p_keep_goal_allocations
  );
end;
$$;

revoke all on function public.save_document_asset_with_goal(uuid, text, uuid, jsonb, uuid, jsonb, boolean)
  from public, anon;
grant execute on function public.save_document_asset_with_goal(uuid, text, uuid, jsonb, uuid, jsonb, boolean)
  to authenticated;
