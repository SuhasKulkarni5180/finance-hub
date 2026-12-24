create function public.require_quick_investment_goal()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.transaction_type = 'investment' and new.goal_id is null then
    if tg_op = 'UPDATE' and old.goal_id is not null then
      raise exception 'Cannot remove the goal from an investment transaction. Delete the transaction or choose another goal first.';
    end if;
    raise exception 'Choose a goal for the investment.';
  end if;
  return new;
end;
$$;

create trigger quick_investment_goal_required
  before insert or update of transaction_type, goal_id on public.quick_transactions
  for each row execute function public.require_quick_investment_goal();
