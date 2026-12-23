alter table public.financial_goals
  add column achieved_at timestamptz,
  add column achievement_date_unknown boolean not null default false,
  add column archived_at timestamptz,
  add column archive_date_unknown boolean not null default false;

update public.financial_goals g
set achievement_date_unknown = true
where g.status = 'completed' or (
  g.target_amount > 0 and
  (select coalesce(sum(v.current_value * aa.allocation_percent / 100), 0)
    from public.asset_allocations aa
    join public.goal_asset_values v on v.user_id = aa.user_id and v.id = aa.goal_asset_id
    where aa.user_id = g.user_id and aa.goal_id = g.id) >= g.target_amount
);

update public.financial_goals set archive_date_unknown = true where status = 'archived';

create function public.record_goal_achievement(p_user_id uuid, p_goal_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  goal_row public.financial_goals%rowtype;
  funded numeric;
begin
  select * into goal_row from public.financial_goals
    where user_id = p_user_id and id = p_goal_id for update;
  if not found or goal_row.status = 'archived' or goal_row.achieved_at is not null
    or goal_row.achievement_date_unknown or goal_row.target_amount <= 0 then return; end if;
  select coalesce(sum(v.current_value * aa.allocation_percent / 100), 0) into funded
    from public.asset_allocations aa
    join public.goal_asset_values v on v.user_id = aa.user_id and v.id = aa.goal_asset_id
    where aa.user_id = p_user_id and aa.goal_id = p_goal_id;
  if funded >= goal_row.target_amount then
    update public.financial_goals set achieved_at = clock_timestamp()
      where user_id = p_user_id and id = p_goal_id;
  end if;
end;
$$;

create function public.record_goal_achievement_after_allocation()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.record_goal_achievement(new.user_id, new.goal_id);
  return new;
end;
$$;

create trigger asset_allocations_record_goal_achievement
  after insert or update on public.asset_allocations
  for each row execute function public.record_goal_achievement_after_allocation();

create function public.record_goal_achievement_after_asset_change()
returns trigger language plpgsql set search_path = '' as $$
declare linked_goal record;
begin
  for linked_goal in
    select distinct aa.goal_id from public.asset_allocations aa
      join public.goal_assets ga on ga.user_id = aa.user_id and ga.id = aa.goal_asset_id
      where aa.user_id = new.user_id and (
        (tg_table_name = 'financial_accounts' and ga.financial_account_id = new.id)
        or (tg_table_name = 'investment_holdings' and ga.investment_holding_id = new.id)
        or (tg_table_name = 'retirement_accounts' and ga.retirement_account_id = new.id)
      )
      order by aa.goal_id
  loop
    perform public.record_goal_achievement(new.user_id, linked_goal.goal_id);
  end loop;
  return new;
end;
$$;

create trigger financial_accounts_record_goal_achievement
  after update of balance on public.financial_accounts
  for each row execute function public.record_goal_achievement_after_asset_change();
create trigger investment_holdings_record_goal_achievement
  after update of quantity, average_price, current_price on public.investment_holdings
  for each row execute function public.record_goal_achievement_after_asset_change();
create trigger retirement_accounts_record_goal_achievement
  after update of balance on public.retirement_accounts
  for each row execute function public.record_goal_achievement_after_asset_change();

create function public.record_goal_dates()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'archived' and old.status <> 'archived' then
    new.archived_at := clock_timestamp();
    new.archive_date_unknown := false;
  elsif new.status <> 'archived' and old.status = 'archived' then
    new.archived_at := null;
    new.archive_date_unknown := false;
  end if;
  return new;
end;
$$;

create trigger financial_goals_record_archive_date
  before update of status on public.financial_goals
  for each row execute function public.record_goal_dates();

create function public.guard_archived_goal_edits()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'archived' and (
    (to_jsonb(new) - array['status', 'updated_at', 'archived_at', 'archive_date_unknown'])
      is distinct from
    (to_jsonb(old) - array['status', 'updated_at', 'archived_at', 'archive_date_unknown'])
    or new.status not in ('archived', 'active')
  ) then
    raise exception 'Restore the archived goal before editing it.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger financial_goals_guard_archived_edits
  before update on public.financial_goals
  for each row execute function public.guard_archived_goal_edits();

create function public.guard_archived_goal_deletion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (old.status in ('archived', 'completed') or old.achieved_at is not null or old.achievement_date_unknown)
    and pg_trigger_depth() = 1 then
    raise exception 'Achieved or archived goal deletion is unavailable until investment ownership can be verified.'
      using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger financial_goals_guard_archived_deletion
  before delete on public.financial_goals
  for each row execute function public.guard_archived_goal_deletion();

create function public.record_goal_achievement_after_target_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.record_goal_achievement(new.user_id, new.id);
  return new;
end;
$$;

create trigger financial_goals_record_achievement
  after update of target_amount, status on public.financial_goals
  for each row execute function public.record_goal_achievement_after_target_change();
