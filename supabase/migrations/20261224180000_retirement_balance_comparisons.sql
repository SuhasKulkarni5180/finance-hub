create table public.retirement_balance_comparisons (
  user_id uuid not null references auth.users(id) on delete cascade,
  retirement_account_id uuid not null,
  previous_balance numeric(18, 2) not null check (previous_balance >= 0),
  current_balance numeric(18, 2) not null check (current_balance >= 0),
  recorded_at timestamptz not null default now(),
  primary key (user_id, retirement_account_id),
  foreign key (user_id, retirement_account_id)
    references public.retirement_accounts(user_id, id) on delete cascade
);

alter table public.retirement_balance_comparisons enable row level security;
create policy "Users read their retirement balance comparisons"
  on public.retirement_balance_comparisons for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.retirement_balance_comparisons from public, anon, authenticated;
grant select on public.retirement_balance_comparisons to authenticated;

create function public.record_retirement_balance_comparison()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.retirement_balance_comparisons
    (user_id, retirement_account_id, previous_balance, current_balance, recorded_at)
  values (new.user_id, new.id, old.balance, new.balance, pg_catalog.clock_timestamp())
  on conflict (user_id, retirement_account_id) do update
    set previous_balance = excluded.previous_balance,
        current_balance = excluded.current_balance,
        recorded_at = excluded.recorded_at;
  return new;
end;
$$;
revoke all on function public.record_retirement_balance_comparison() from public, anon, authenticated;
create trigger retirement_balance_comparison
  after update of balance on public.retirement_accounts
  for each row execute function public.record_retirement_balance_comparison();
