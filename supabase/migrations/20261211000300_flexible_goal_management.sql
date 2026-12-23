alter table public.financial_goals
  drop constraint if exists financial_goals_category_check,
  drop constraint if exists financial_goals_status_check,
  alter column category drop not null,
  add constraint financial_goals_status_check
    check (status in ('active', 'paused', 'completed', 'archived'));
