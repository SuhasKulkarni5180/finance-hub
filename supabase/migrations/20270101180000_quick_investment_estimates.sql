alter table public.quick_transactions
  add column estimate_holding_id uuid,
  add column estimate_active boolean not null default false,
  add constraint quick_estimate_holding_fk foreign key (user_id, estimate_holding_id)
    references public.investment_holdings (user_id, id) on delete set null (estimate_holding_id),
  add constraint quick_estimate_active_holding_check check (not estimate_active or estimate_holding_id is not null);

create function public.validate_quick_investment_estimate()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.estimate_holding_id is null then
    if new.estimate_active then
      raise exception 'Choose a broker holding for the estimate.';
    end if;
    return new;
  end if;
  if new.transaction_type <> 'investment' then
    raise exception 'Only investment transactions can have an investment estimate.';
  end if;
  if tg_op = 'UPDATE' and new.estimate_holding_id is not distinct from old.estimate_holding_id
      and new.goal_id is not distinct from old.goal_id
      and new.category is not distinct from old.category
      and new.transaction_type is not distinct from old.transaction_type
      and (not new.estimate_active or old.estimate_active) then
    return new;
  end if;
  if not exists (
    select 1
    from public.investment_holdings h
    join public.goal_assets ga on ga.user_id = h.user_id and ga.investment_holding_id = h.id
    join public.asset_allocations aa on aa.user_id = ga.user_id and aa.goal_asset_id = ga.id
    join public.financial_goals g on g.user_id = aa.user_id and g.id = aa.goal_id
    where h.user_id = new.user_id and h.id = new.estimate_holding_id
      and h.source in ('zerodha', 'zerodha_coin')
      and aa.goal_id = new.goal_id and g.status = 'active'
      and ((new.category in ('mutual_fund', 'sip') and h.holding_type = 'mutual_fund')
        or (new.category = 'stock' and h.holding_type = 'equity'))
  ) then
    raise exception 'Choose a matching broker holding linked to this active goal.';
  end if;
  return new;
end;
$$;

create trigger quick_investment_estimate_validate
  before insert or update of estimate_holding_id, estimate_active, transaction_type, category, goal_id
  on public.quick_transactions for each row execute function public.validate_quick_investment_estimate();

create function public.guard_pending_estimate_holding_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.quick_transactions q
      where q.user_id = old.user_id and q.estimate_holding_id = old.id and q.estimate_active) then
    raise exception 'Resolve pending investment estimates before removing this holding.';
  end if;
  return old;
end;
$$;

create trigger investment_holdings_guard_pending_estimate
  before delete on public.investment_holdings
  for each row execute function public.guard_pending_estimate_holding_delete();

create function public.replace_synced_kite_holdings(p_user_id uuid, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.investment_holdings (
    user_id, financial_account_id, provider_holding_id, symbol, name, exchange, quantity,
    average_price, current_price, folio, last_price_date, holding_type, currency, source, as_of
  )
  select p_user_id, r.financial_account_id, r.provider_holding_id, r.symbol, r.name, r.exchange,
    r.quantity, r.average_price, r.current_price, r.folio, r.last_price_date,
    r.holding_type, r.currency, r.source, r.as_of
  from jsonb_to_recordset(p_rows) as r(
    financial_account_id uuid, provider_holding_id text, symbol text, name text, exchange text,
    quantity numeric, average_price numeric, current_price numeric, folio text, last_price_date date,
    holding_type text, currency text, source text, as_of timestamptz
  )
  on conflict (user_id, provider_holding_id) do update set
    financial_account_id = excluded.financial_account_id,
    symbol = excluded.symbol, name = excluded.name, exchange = excluded.exchange,
    quantity = excluded.quantity, average_price = excluded.average_price, current_price = excluded.current_price,
    folio = excluded.folio, last_price_date = excluded.last_price_date, holding_type = excluded.holding_type,
    currency = excluded.currency, source = excluded.source, as_of = excluded.as_of;

  delete from public.investment_holdings h
  where h.user_id = p_user_id and h.source in ('zerodha', 'zerodha_coin')
    and not exists (
      select 1 from jsonb_to_recordset(p_rows) as r(provider_holding_id text)
      where r.provider_holding_id = h.provider_holding_id
    );
end;
$$;
revoke all on function public.replace_synced_kite_holdings(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.replace_synced_kite_holdings(uuid, jsonb) to service_role;

create function public.set_quick_investment_estimate(p_quick_id uuid, p_holding_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required.'; end if;
  update public.quick_transactions
    set estimate_holding_id = p_holding_id, estimate_active = true
    where user_id = auth.uid() and id = p_quick_id and estimate_holding_id is null;
  if not found then raise exception 'This transaction is unavailable or already assigned.'; end if;
end;
$$;

create function public.resolve_quick_investment_estimate(p_quick_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required.'; end if;
  update public.quick_transactions set estimate_active = false
    where user_id = auth.uid() and id = p_quick_id and estimate_active;
  if not found then raise exception 'This pending estimate is no longer available.'; end if;
end;
$$;

grant insert (estimate_holding_id, estimate_active), update (estimate_holding_id, estimate_active)
  on public.quick_transactions to authenticated;
revoke all on function public.set_quick_investment_estimate(uuid, uuid) from public, anon;
revoke all on function public.resolve_quick_investment_estimate(uuid) from public, anon;
grant execute on function public.set_quick_investment_estimate(uuid, uuid) to authenticated;
grant execute on function public.resolve_quick_investment_estimate(uuid) to authenticated;
