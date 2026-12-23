alter table public.investment_holdings
  add column if not exists folio text,
  add column if not exists last_price_date date,
  drop constraint if exists investment_holdings_source_check,
  add constraint investment_holdings_source_check
    check (source in ('manual', 'zerodha', 'zerodha_coin')),
  add constraint investment_holdings_coin_mutual_fund_check
    check (source <> 'zerodha_coin' or holding_type = 'mutual_fund');

create or replace function public.sync_investment_holding_goal_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  asset_kind text;
begin
  if new.source = 'zerodha' then
    asset_kind := 'zerodha_holding';
  elsif new.source = 'zerodha_coin' or new.holding_type = 'mutual_fund' then
    asset_kind := 'mutual_fund';
  else
    delete from public.goal_assets
      where user_id = new.user_id and investment_holding_id = new.id;
    return new;
  end if;

  insert into public.goal_assets (user_id, asset_type, investment_holding_id)
  values (new.user_id, asset_kind, new.id)
  on conflict (user_id, investment_holding_id)
  do update set asset_type = excluded.asset_type;
  return new;
end;
$$;

update public.goal_assets ga
set asset_type = 'mutual_fund'
from public.investment_holdings ih
where ga.investment_holding_id = ih.id
  and ga.user_id = ih.user_id
  and ih.source = 'zerodha_coin'
  and ga.asset_type is distinct from 'mutual_fund';
