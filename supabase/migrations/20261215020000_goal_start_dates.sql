alter table public.financial_goals
  add column start_date date,
  add constraint financial_goals_date_order_check
    check (start_date is null or target_date is null or start_date <= target_date);

create function public.save_asset_with_goal_dates(
  p_asset_type text,
  p_asset_id uuid,
  p_asset jsonb,
  p_goal_id uuid,
  p_new_goal jsonb,
  p_keep_goal_allocations boolean,
  p_expected_user_id uuid
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  result jsonb;
begin
  if jsonb_typeof(p_new_goal) is distinct from 'object'
    or nullif(p_new_goal ->> 'start_date', '') is null then
    raise exception 'Enter a start date for the new goal.' using errcode = '22023';
  end if;

  result := public.save_asset_with_wealth_goal(
    p_asset_type, p_asset_id, p_asset, p_goal_id, p_new_goal, p_keep_goal_allocations, p_expected_user_id
  );
  update public.financial_goals
    set start_date = (p_new_goal ->> 'start_date')::date
    where id = (result ->> 'goal_id')::uuid and user_id = auth.uid();
  if not found then
    raise exception 'Could not save the goal start date.' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

revoke all on function public.save_asset_with_goal_dates(text, uuid, jsonb, uuid, jsonb, boolean, uuid)
  from public, anon;
grant execute on function public.save_asset_with_goal_dates(text, uuid, jsonb, uuid, jsonb, boolean, uuid)
  to authenticated;
