create table public.investment_funding_schedules (
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_asset_id uuid not null,
  frequency text not null check (frequency in ('monthly', 'quarterly', 'yearly', 'flexible')),
  amount numeric(18,2),
  first_due_date date,
  created_at timestamptz not null default now(),
  primary key (user_id, goal_asset_id),
  foreign key (user_id, goal_asset_id) references public.goal_assets(user_id, id) on delete cascade,
  check ((frequency = 'flexible' and amount is null and first_due_date is null)
    or (frequency <> 'flexible' and amount > 0 and amount is not null and first_due_date is not null))
);
alter table public.investment_funding_schedules enable row level security;
create policy "Owners manage funding schedules" on public.investment_funding_schedules
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.investment_funding_schedules from public, anon, authenticated;
grant select on public.investment_funding_schedules to authenticated;

create function public.save_investment_funding_schedule(
  p_asset_id uuid, p_frequency text, p_amount numeric, p_first_due_date date
) returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Authentication is required.'; end if;
  if not exists (select 1 from public.goal_assets ga
      where ga.user_id = owner_id and ga.id = p_asset_id and ga.retirement_account_id is null) then
    raise exception 'This investment is unavailable. Retirement uses balance growth instead.';
  end if;
  if exists (select 1 from public.asset_allocations aa join public.financial_goals g
      on g.user_id = aa.user_id and g.id = aa.goal_id
      where aa.user_id = owner_id and aa.goal_asset_id = p_asset_id and g.status = 'archived') then
    raise exception 'Restore the archived goal before changing this funding schedule.';
  end if;
  if p_frequency is null or p_frequency not in ('monthly', 'quarterly', 'yearly', 'flexible') then
    raise exception 'Choose a funding frequency.';
  end if;
  if p_frequency <> 'flexible' and (p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2)
      or p_amount::text in ('NaN', 'Infinity', '-Infinity') or p_first_due_date is null
      or not isfinite(p_first_due_date)) then
    raise exception 'Enter a positive installment amount and valid first due date.';
  end if;
  insert into public.investment_funding_schedules(user_id, goal_asset_id, frequency, amount, first_due_date)
    values (owner_id, p_asset_id, p_frequency,
      case when p_frequency = 'flexible' then null else p_amount end,
      case when p_frequency = 'flexible' then null else p_first_due_date end)
    on conflict (user_id, goal_asset_id) do update set frequency = excluded.frequency,
      amount = excluded.amount, first_due_date = excluded.first_due_date;
end;
$$;
revoke all on function public.save_investment_funding_schedule(uuid, text, numeric, date) from public, anon;
grant execute on function public.save_investment_funding_schedule(uuid, text, numeric, date) to authenticated;
