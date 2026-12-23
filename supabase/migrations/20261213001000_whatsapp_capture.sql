alter table public.bank_transactions
  add constraint bank_transactions_user_id_id_key unique (user_id, id);

create table public.whatsapp_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sender_hash text not null unique check (sender_hash ~ '^[0-9a-f]{64}$'),
  connected_at timestamptz not null default now()
);

create table public.whatsapp_link_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);

create table public.whatsapp_sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  version bigint not null default 0,
  state jsonb,
  updated_at timestamptz not null default now()
);

create table public.whatsapp_inbox (
  message_id text primary key check (char_length(message_id) between 1 and 200),
  user_id uuid not null references auth.users (id) on delete cascade,
  response text not null check (char_length(response) <= 4096),
  created_at timestamptz not null default now()
);

create table public.whatsapp_rate_limits (
  sender_hash text primary key check (sender_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  message_count integer not null check (message_count > 0)
);

create table public.whatsapp_rate_receipts (
  message_id text primary key check (char_length(message_id) between 1 and 200),
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index whatsapp_rate_receipts_created_idx on public.whatsapp_rate_receipts (created_at);
create index whatsapp_rate_limits_started_idx on public.whatsapp_rate_limits (window_started_at);

create table public.whatsapp_captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null default 'whatsapp' check (source = 'whatsapp'),
  amount numeric(18, 2) not null check (amount > 0),
  transaction_type text not null check (transaction_type in ('expense', 'investment', 'protection', 'liability')),
  category text not null check (char_length(category) between 1 and 80),
  subcategory text check (subcategory is null or char_length(subcategory) <= 100),
  goal_id uuid,
  description text not null default '' check (char_length(description) <= 500),
  note text check (note is null or char_length(note) <= 500),
  capture_datetime timestamptz not null,
  reconciliation_status text not null default 'pending' check (reconciliation_status in ('pending', 'matched')),
  statement_transaction_id uuid,
  match_method text check (match_method in ('automatic', 'manual')),
  match_score integer check (match_score between 0 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, statement_transaction_id),
  foreign key (user_id, goal_id) references public.financial_goals (user_id, id) on delete set null (goal_id),
  foreign key (user_id, statement_transaction_id) references public.bank_transactions (user_id, id) on delete set null (statement_transaction_id),
  check ((reconciliation_status = 'pending' and statement_transaction_id is null and match_method is null and match_score is null)
    or (reconciliation_status = 'matched' and statement_transaction_id is not null and match_method is not null))
);

create table public.whatsapp_rejected_matches (
  user_id uuid not null references auth.users (id) on delete cascade,
  capture_id uuid not null,
  statement_transaction_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, capture_id, statement_transaction_id),
  foreign key (user_id, capture_id) references public.whatsapp_captures (user_id, id) on delete cascade,
  foreign key (user_id, statement_transaction_id) references public.bank_transactions (user_id, id) on delete cascade
);

create function public.reset_deleted_whatsapp_statement()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.statement_transaction_id is not null and new.statement_transaction_id is null then
    new.reconciliation_status := 'pending';
    new.match_method := null;
    new.match_score := null;
  end if;
  return new;
end;
$$;
create trigger whatsapp_captures_reset_deleted_statement
  before update on public.whatsapp_captures for each row execute function public.reset_deleted_whatsapp_statement();

create index whatsapp_captures_user_time_idx on public.whatsapp_captures (user_id, capture_datetime desc);
alter table public.whatsapp_links enable row level security;
alter table public.whatsapp_link_codes enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.whatsapp_inbox enable row level security;
alter table public.whatsapp_rate_limits enable row level security;
alter table public.whatsapp_rate_receipts enable row level security;
alter table public.whatsapp_captures enable row level security;
alter table public.whatsapp_rejected_matches enable row level security;

create policy "Users can see their WhatsApp connection"
  on public.whatsapp_links for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can read their WhatsApp captures"
  on public.whatsapp_captures for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can delete their WhatsApp captures"
  on public.whatsapp_captures for delete to authenticated using (user_id = (select auth.uid()));
create policy "Users can manage their rejected WhatsApp matches"
  on public.whatsapp_rejected_matches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.whatsapp_links, public.whatsapp_link_codes, public.whatsapp_sessions,
  public.whatsapp_inbox, public.whatsapp_rate_limits, public.whatsapp_rate_receipts,
  public.whatsapp_captures, public.whatsapp_rejected_matches from public, anon, authenticated;
grant select (user_id, connected_at) on public.whatsapp_links to authenticated;
grant select, delete on public.whatsapp_captures to authenticated;
grant select, insert, delete on public.whatsapp_rejected_matches to authenticated;
grant all on public.whatsapp_links, public.whatsapp_link_codes, public.whatsapp_sessions,
  public.whatsapp_inbox, public.whatsapp_rate_limits, public.whatsapp_rate_receipts,
  public.whatsapp_captures, public.whatsapp_rejected_matches to service_role;

create function public.reserve_whatsapp_sender(p_sender_hash text, p_message_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  delete from public.whatsapp_rate_receipts where created_at < now() - interval '48 hours';
  delete from public.whatsapp_rate_limits where window_started_at < now() - interval '48 hours';
  insert into public.whatsapp_rate_receipts (message_id, sender_hash)
    values (p_message_id, p_sender_hash) on conflict (message_id) do nothing;
  if not found then
    return exists (select 1 from public.whatsapp_rate_receipts
      where message_id = p_message_id and sender_hash = p_sender_hash);
  end if;
  insert into public.whatsapp_rate_limits (sender_hash, window_started_at, message_count)
    values (p_sender_hash, now(), 1)
    on conflict (sender_hash) do update set
      message_count = case when public.whatsapp_rate_limits.window_started_at <= now() - interval '1 minute'
        then 1 else public.whatsapp_rate_limits.message_count + 1 end,
      window_started_at = case when public.whatsapp_rate_limits.window_started_at <= now() - interval '1 minute'
        then now() else public.whatsapp_rate_limits.window_started_at end
    returning message_count into total;
  if total > 30 then
    delete from public.whatsapp_rate_receipts where message_id = p_message_id;
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.reserve_whatsapp_sender(text, text) from public, anon, authenticated;
grant execute on function public.reserve_whatsapp_sender(text, text) to service_role;

create function public.redeem_whatsapp_link(p_code_hash text, p_sender_hash text, p_message_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  prior text;
  reply text := 'WhatsApp is connected to your Finance Hub account. Send an amount to start.';
begin
  select inbox.response into prior from public.whatsapp_inbox inbox
    join public.whatsapp_links link on link.user_id = inbox.user_id
    where inbox.message_id = p_message_id and link.sender_hash = p_sender_hash;
  if found then return prior; end if;
  select user_id into owner from public.whatsapp_link_codes
    where code_hash = p_code_hash and expires_at > now() for update;
  if owner is null then return 'That connection code is invalid or expired. Generate a new code in Finance Hub.'; end if;
  if exists (select 1 from public.whatsapp_links where sender_hash = p_sender_hash and user_id <> owner) then
    return 'This WhatsApp number is already connected. Disconnect it from the other account first.';
  end if;
  insert into public.whatsapp_links (user_id, sender_hash)
    values (owner, p_sender_hash)
    on conflict (user_id) do update set sender_hash = excluded.sender_hash, connected_at = now();
  delete from public.whatsapp_sessions where user_id = owner;
  delete from public.whatsapp_link_codes where user_id = owner;
  insert into public.whatsapp_inbox (message_id, user_id, response) values (p_message_id, owner, reply);
  return reply;
end;
$$;
revoke all on function public.redeem_whatsapp_link(text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_whatsapp_link(text, text, text) to service_role;

create function public.disconnect_whatsapp(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.whatsapp_links where user_id = p_user_id;
  delete from public.whatsapp_link_codes where user_id = p_user_id;
  delete from public.whatsapp_sessions where user_id = p_user_id;
end;
$$;
revoke all on function public.disconnect_whatsapp(uuid) from public, anon, authenticated;
grant execute on function public.disconnect_whatsapp(uuid) to service_role;

create function public.process_whatsapp_capture(
  p_sender_hash text, p_message_id text, p_version bigint, p_state jsonb,
  p_capture jsonb, p_new_goal jsonb, p_response text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  current_version bigint;
  prior text;
  goal uuid;
begin
  select user_id into owner from public.whatsapp_links where sender_hash = p_sender_hash for update;
  if owner is null then raise exception 'WhatsApp account is not linked.'; end if;
  select response into prior from public.whatsapp_inbox where message_id = p_message_id and user_id = owner;
  if found then return jsonb_build_object('response', prior, 'duplicate', true); end if;
  select version into current_version from public.whatsapp_sessions where user_id = owner;
  if coalesce(current_version, 0) <> p_version then
    return jsonb_build_object('conflict', true);
  end if;
  if p_capture is not null then
    goal := nullif(p_capture ->> 'goal_id', '')::uuid;
    if p_new_goal is not null then
      if p_capture ->> 'transaction_type' <> 'investment' or goal is not null
        or char_length(trim(coalesce(p_new_goal ->> 'name', ''))) not between 1 and 100 then
        raise exception 'Invalid new goal.';
      end if;
      insert into public.financial_goals (user_id, name, category, target_amount)
        values (owner, trim(p_new_goal ->> 'name'), 'other', (p_new_goal ->> 'target_amount')::numeric)
        returning id into goal;
    end if;
    if goal is not null and not exists (
      select 1 from public.financial_goals where user_id = owner and id = goal and status = 'active'
    ) then raise exception 'The selected goal is no longer active.'; end if;
    insert into public.whatsapp_captures (
      user_id, amount, transaction_type, category, subcategory, goal_id, description, note, capture_datetime
    ) values (
      owner, (p_capture ->> 'amount')::numeric, p_capture ->> 'transaction_type',
      p_capture ->> 'category', p_capture ->> 'subcategory', goal,
      coalesce(p_capture ->> 'description', ''), p_capture ->> 'note', (p_capture ->> 'capture_datetime')::timestamptz
    );
  end if;
  insert into public.whatsapp_sessions (user_id, version, state, updated_at)
    values (owner, p_version + 1, p_state, now())
    on conflict (user_id) do update set version = excluded.version, state = excluded.state, updated_at = now();
  insert into public.whatsapp_inbox (message_id, user_id, response) values (p_message_id, owner, p_response);
  return jsonb_build_object('response', p_response, 'duplicate', false);
end;
$$;
revoke all on function public.process_whatsapp_capture(text, text, bigint, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.process_whatsapp_capture(text, text, bigint, jsonb, jsonb, jsonb, text) to service_role;

create function public.reconcile_whatsapp_capture(p_capture_id uuid, p_transaction_id uuid, p_method text, p_score integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
begin
  if owner is null then raise exception 'Authentication is required.'; end if;
  if p_method is null or p_score is null or p_method not in ('manual', 'automatic') or p_score not between 0 and 100
    or (p_method = 'automatic' and p_score <= 90) then raise exception 'Invalid reconciliation method.'; end if;
  if p_method = 'automatic' then
    raise exception 'Automatic reconciliation requires statement transaction times, which are not currently stored.';
  end if;
  if not exists (select 1 from public.bank_transactions
    where user_id = owner and id = p_transaction_id and direction = 'debit') then
    raise exception 'Statement transaction not found.';
  end if;
  update public.whatsapp_captures set reconciliation_status = 'matched',
    statement_transaction_id = p_transaction_id, match_method = p_method, match_score = p_score
    where user_id = owner and id = p_capture_id and reconciliation_status = 'pending';
  if not found then raise exception 'Pending capture not found.'; end if;
end;
$$;
revoke all on function public.reconcile_whatsapp_capture(uuid, uuid, text, integer) from public, anon;
grant execute on function public.reconcile_whatsapp_capture(uuid, uuid, text, integer) to authenticated;

create function public.unlink_whatsapp_capture(p_capture_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required.'; end if;
  update public.whatsapp_captures set reconciliation_status = 'pending',
    statement_transaction_id = null, match_method = null, match_score = null
    where user_id = auth.uid() and id = p_capture_id and reconciliation_status = 'matched';
  if not found then raise exception 'Matched capture not found.'; end if;
end;
$$;
revoke all on function public.unlink_whatsapp_capture(uuid) from public, anon;
grant execute on function public.unlink_whatsapp_capture(uuid) to authenticated;
