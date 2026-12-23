create function public.guard_archived_goal_reference()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  goal_status text;
begin
  if tg_op = 'UPDATE' and tg_table_name = 'quick_transactions'
    and new.goal_id is not distinct from old.goal_id
    and new.user_id is not distinct from old.user_id then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.goal_id is not null then
    select status into goal_status from public.financial_goals
      where id = old.goal_id and user_id = old.user_id for share;
    if goal_status = 'archived' then
      raise exception 'Restore the archived goal before changing its records.' using errcode = '23514';
    end if;
  end if;
  if new.goal_id is null then return new; end if;

  select status into goal_status
    from public.financial_goals
    where id = new.goal_id and user_id = new.user_id
    for share;
  if not found then
    raise exception 'Goal was not found for this user.' using errcode = '23503';
  end if;
  if goal_status = 'archived' then
    raise exception 'Restore the archived goal before adding investments or contributions.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger asset_allocations_guard_archived_goal
  before insert or update on public.asset_allocations
  for each row execute function public.guard_archived_goal_reference();
create trigger goal_contributions_guard_archived_goal
  before insert or update on public.goal_contributions
  for each row execute function public.guard_archived_goal_reference();
create trigger quick_transactions_guard_archived_goal
  before insert or update of goal_id, user_id on public.quick_transactions
  for each row execute function public.guard_archived_goal_reference();

create function public.guard_archived_allocation_deletion()
returns trigger language plpgsql set search_path = '' as $$
declare goal_status text;
begin
  if pg_trigger_depth() > 1 then return old; end if;
  select status into goal_status from public.financial_goals
    where id = old.goal_id and user_id = old.user_id for share;
  if goal_status = 'archived' then
    raise exception 'Restore the archived goal before changing its records.' using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger asset_allocations_guard_archived_deletion
  before delete on public.asset_allocations
  for each row execute function public.guard_archived_allocation_deletion();
create trigger goal_contributions_guard_archived_deletion
  before delete on public.goal_contributions
  for each row execute function public.guard_archived_allocation_deletion();

create function public.guard_archived_goal_investment_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  linked_goal record;
begin
  if num_nonnulls(new.investment_account_id, new.investment_holding_id,
    new.investment_retirement_account_id) = 0 then return new; end if;
  if tg_op = 'UPDATE' and row(new.user_id, new.amount, new.transaction_date,
      new.investment_account_id, new.investment_holding_id, new.investment_retirement_account_id)
    is not distinct from row(old.user_id, old.amount, old.transaction_date,
      old.investment_account_id, old.investment_holding_id, old.investment_retirement_account_id) then
    return new;
  end if;

  for linked_goal in
    select g.status
      from public.goal_assets ga
      join public.asset_allocations aa on aa.user_id = ga.user_id and aa.goal_asset_id = ga.id
      join public.financial_goals g on g.user_id = aa.user_id and g.id = aa.goal_id
      where ga.user_id = new.user_id and (
        ga.financial_account_id = new.investment_account_id
        or ga.investment_holding_id = new.investment_holding_id
        or ga.retirement_account_id = new.investment_retirement_account_id
      )
      order by g.id
      for share of g
  loop
    if linked_goal.status = 'archived' then
      raise exception 'Restore the archived goal before adding a contribution to its investment.'
        using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;

create trigger bank_transactions_guard_archived_goal_investment
  before insert or update of user_id, amount, transaction_date,
    investment_account_id, investment_holding_id, investment_retirement_account_id
  on public.bank_transactions
  for each row execute function public.guard_archived_goal_investment_contribution();
