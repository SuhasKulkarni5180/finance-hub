create or replace function public.record_goal_achievement(p_user_id uuid, p_goal_id uuid)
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
  if not found or goal_row.status = 'archived' or goal_row.target_amount <= 0 then return; end if;

  select coalesce(sum(v.current_value * aa.allocation_percent / 100), 0) into funded
    from public.asset_allocations aa
    join public.goal_asset_values v on v.user_id = aa.user_id and v.id = aa.goal_asset_id
    where aa.user_id = p_user_id and aa.goal_id = p_goal_id;

  if funded >= goal_row.target_amount then
    if goal_row.achieved_at is null and not goal_row.achievement_date_unknown then
      update public.financial_goals set achieved_at = clock_timestamp()
        where user_id = p_user_id and id = p_goal_id;
    end if;
  elsif goal_row.achieved_at is not null or goal_row.achievement_date_unknown or goal_row.status = 'completed' then
    update public.financial_goals
      set achieved_at = null, achievement_date_unknown = false,
        status = case when status = 'completed' then 'active' else status end
      where user_id = p_user_id and id = p_goal_id;
  end if;
end;
$$;

create or replace function public.record_goal_achievement_after_allocation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    perform public.record_goal_achievement(old.user_id, old.goal_id);
  end if;
  if tg_op <> 'DELETE' and (tg_op = 'INSERT'
    or (old.user_id, old.goal_id) is distinct from (new.user_id, new.goal_id)) then
    perform public.record_goal_achievement(new.user_id, new.goal_id);
  end if;
  return null;
end;
$$;

drop trigger asset_allocations_record_goal_achievement on public.asset_allocations;
create trigger asset_allocations_record_goal_achievement
  after insert or update or delete on public.asset_allocations
  for each row execute function public.record_goal_achievement_after_allocation();

do $$
declare goal_row record;
begin
  for goal_row in
    select user_id, id from public.financial_goals
    where status <> 'archived'
      and (achieved_at is not null or achievement_date_unknown or status = 'completed')
    order by user_id, id
  loop
    perform public.record_goal_achievement(goal_row.user_id, goal_row.id);
  end loop;
end;
$$;
