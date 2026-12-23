alter table public.financial_goals
  add column wealth_type text check (wealth_type in ('planned', 'uncommitted'));

alter table public.financial_goals
  alter column wealth_type set default 'planned';

create function public.save_asset_with_wealth_goal(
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
  selected_wealth_type text;
begin
  if p_new_goal is not null then
    selected_wealth_type := coalesce(p_new_goal ->> 'wealth_type', 'planned');
    if selected_wealth_type not in ('planned', 'uncommitted') then
      raise exception 'Choose a valid wealth type.' using errcode = '22023';
    end if;
  end if;

  if p_expected_user_id is not null then
    result := public.save_document_asset_with_goal(
      p_expected_user_id, p_asset_type, p_asset_id, p_asset, p_goal_id, p_new_goal, p_keep_goal_allocations
    );
  else
    result := public.save_financial_asset_with_goal(
      p_asset_type, p_asset_id, p_asset, p_goal_id, p_new_goal, p_keep_goal_allocations
    );
  end if;

  if p_new_goal is not null and selected_wealth_type <> 'planned' then
    update public.financial_goals set wealth_type = selected_wealth_type
      where id = (result ->> 'goal_id')::uuid and user_id = auth.uid();
    if not found then
      raise exception 'Could not save the goal wealth type.' using errcode = 'P0002';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.save_asset_with_wealth_goal(text, uuid, jsonb, uuid, jsonb, boolean, uuid)
  from public, anon;
grant execute on function public.save_asset_with_wealth_goal(text, uuid, jsonb, uuid, jsonb, boolean, uuid)
  to authenticated;
