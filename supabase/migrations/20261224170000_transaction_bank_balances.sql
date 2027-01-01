alter table public.financial_accounts add column balance_tracking_start_date date;

alter table public.quick_transactions
  add column balance_account_id uuid,
  add constraint quick_balance_account_owner_fkey
    foreign key (user_id, balance_account_id) references public.financial_accounts(user_id, id);

alter table public.bank_transactions
  add column balance_account_id uuid,
  add constraint statement_balance_account_owner_fkey
    foreign key (user_id, balance_account_id) references public.financial_accounts(user_id, id);

grant insert (balance_account_id) on public.quick_transactions to authenticated;

create table public.bank_balance_reset_guard (
  backend_id integer not null,
  transaction_id bigint not null,
  user_id uuid not null,
  primary key (backend_id, transaction_id, user_id)
);
alter table public.bank_balance_reset_guard enable row level security;
revoke all on public.bank_balance_reset_guard from public, anon, authenticated;

create function public.adjust_transaction_bank_balance(p_owner uuid, p_account uuid, p_change numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_account is null or p_change = 0 then return; end if;
  update public.financial_accounts set balance = balance + p_change
    where user_id = p_owner and id = p_account and balance_type = 'asset'
      and account_type in ('bank', 'savings_account', 'current_account')
      and balance + p_change >= 0;
  if not found then
    raise exception 'The selected bank account is unavailable or has insufficient balance for this change.';
  end if;
end;
$$;
revoke all on function public.adjust_transaction_bank_balance(uuid, uuid, numeric) from public, anon, authenticated;

create function public.apply_transaction_bank_balance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_amount numeric := 0;
  new_amount numeric := 0;
  old_account uuid;
  new_account uuid;
  owner uuid;
  linked_statement public.bank_transactions%rowtype;
  linked_quick public.quick_transactions%rowtype;
  start_date date;
begin
  owner := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  if tg_op = 'DELETE' and exists (select 1 from public.bank_balance_reset_guard
      where backend_id = pg_catalog.pg_backend_pid() and transaction_id = pg_catalog.txid_current()
        and user_id = owner) then
    return old;
  end if;
  if tg_op <> 'INSERT' then
    old_account := old.balance_account_id;
    if old_account is not null then
      if tg_table_name = 'quick_transactions' then
        old_amount := case when old.transaction_type = 'income' then old.amount else -old.amount end;
      else
        old_amount := case when old.direction = 'credit' then old.amount else -old.amount end;
      end if;
    end if;
  end if;
  if tg_op <> 'DELETE' then
    new_account := new.balance_account_id;
    if new_account is not null then
      select balance_tracking_start_date into start_date from public.financial_accounts
        where user_id = owner and id = new_account and balance_type = 'asset'
          and account_type in ('bank', 'savings_account', 'current_account') for update;
      if not found or start_date is null then
        raise exception 'Set an opening date for this bank account in Settings first.';
      end if;
      if new.transaction_date < start_date then
        raise exception 'The transaction is before this account''s opening date.';
      end if;
      if new.transaction_date > current_date then
        raise exception 'Future-dated transactions cannot affect the current bank balance.';
      end if;
    end if;
    if tg_table_name = 'quick_transactions' then
      if new_account is not null and new.salary_account_id is not null then
        raise exception 'Salary is already applied to its selected bank account.';
      end if;
      if new_account is not null then
        new_amount := case when new.transaction_type = 'income' then new.amount else -new.amount end;
      end if;
      if new.statement_transaction_id is not null then
        select * into linked_statement from public.bank_transactions
          where user_id = owner and id = new.statement_transaction_id for update;
        if found and linked_statement.balance_account_id is not null
            and (new_account is not null or new.salary_account_id is not null) then
          raise exception 'Both entries affect a bank balance. Remove one bank assignment before matching.';
        end if;
        if found and linked_statement.financial_account_id is not null
            and coalesce(new_account, new.salary_account_id) is not null
            and linked_statement.financial_account_id <> coalesce(new_account, new.salary_account_id) then
          raise exception 'The matched entries refer to different bank accounts.';
        end if;
        if found and (new_account is not null or new.salary_account_id is not null
            or linked_statement.balance_account_id is not null)
            and (new.amount <> linked_statement.amount
              or (new.transaction_type = 'income') <> (linked_statement.direction = 'credit')) then
          raise exception 'Bank-assigned matches must have the same amount and direction.';
        end if;
      end if;
    else
      if new_account is not null and new.split_parent_id is not null then
        raise exception 'Assign the original bank payment, not a split allocation.';
      end if;
      if new_account is not null and new.financial_account_id is not null
          and new_account <> new.financial_account_id then
        raise exception 'Assign this statement transaction to its imported bank account.';
      end if;
      if new_account is not null then
        new_amount := case when new.direction = 'credit' then new.amount else -new.amount end;
        select * into linked_quick from public.quick_transactions
          where user_id = owner and statement_transaction_id = new.id for update;
        if found and (linked_quick.balance_account_id is not null or linked_quick.salary_account_id is not null) then
          raise exception 'The matched Quick Add entry already affects a bank balance.';
        end if;
        if found and (new.amount <> linked_quick.amount
            or (linked_quick.transaction_type = 'income') <> (new.direction = 'credit')) then
          raise exception 'Bank-assigned matches must have the same amount and direction.';
        end if;
      end if;
    end if;
  end if;
  if (old_account, old_amount) is distinct from (new_account, new_amount) then
    perform public.adjust_transaction_bank_balance(owner, old_account, -old_amount);
    perform public.adjust_transaction_bank_balance(owner, new_account, new_amount);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.apply_transaction_bank_balance() from public, anon, authenticated;

create trigger quick_transaction_bank_balance
  before insert or update or delete on public.quick_transactions
  for each row execute function public.apply_transaction_bank_balance();
create trigger statement_transaction_bank_balance
  before insert or update or delete on public.bank_transactions
  for each row execute function public.apply_transaction_bank_balance();

create function public.guard_tracked_bank_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.quick_transactions where user_id = old.user_id and balance_account_id = old.id)
      or exists (select 1 from public.bank_transactions where user_id = old.user_id and balance_account_id = old.id) then
    raise exception 'This account cannot be deleted while linked to transactions, goals, investments or document history.';
  end if;
  return old;
end;
$$;
revoke all on function public.guard_tracked_bank_deletion() from public, anon, authenticated;
create trigger tracked_bank_deletion_guard before delete on public.financial_accounts
  for each row execute function public.guard_tracked_bank_deletion();

create function public.assign_transaction_bank(p_kind text, p_transaction_id uuid, p_account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid();
begin
  if owner is null then raise exception 'Sign in to assign a bank account.'; end if;
  if p_kind = 'quick' then
    update public.quick_transactions set balance_account_id = p_account_id
      where user_id = owner and id = p_transaction_id;
  elsif p_kind = 'statement' then
    update public.bank_transactions set balance_account_id = p_account_id
      where user_id = owner and id = p_transaction_id;
  else
    raise exception 'Invalid transaction type.';
  end if;
  if not found then raise exception 'Transaction not found.'; end if;
end;
$$;
revoke all on function public.assign_transaction_bank(text, uuid, uuid) from public, anon;
grant execute on function public.assign_transaction_bank(text, uuid, uuid) to authenticated;

create function public.start_bank_balance_tracking(p_account_id uuid, p_start_date date, p_expected_balance numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid();
begin
  if owner is null then raise exception 'Sign in to manage bank accounts.'; end if;
  if p_start_date is null or p_start_date > current_date then
    raise exception 'Choose an opening date that is not in the future.';
  end if;
  update public.financial_accounts set balance_tracking_start_date = p_start_date
    where user_id = owner and id = p_account_id and balance_type = 'asset'
      and account_type in ('bank', 'savings_account', 'current_account')
      and balance_tracking_start_date is null and balance = p_expected_balance;
  if not found then
    raise exception 'The account changed or tracking is already enabled. Refresh and try again.';
  end if;
end;
$$;
revoke all on function public.start_bank_balance_tracking(uuid, date, numeric) from public, anon;
grant execute on function public.start_bank_balance_tracking(uuid, date, numeric) to authenticated;

alter function public.reset_user_transactions(uuid) rename to reset_user_transactions_before_bank_tracking;
revoke all on function public.reset_user_transactions_before_bank_tracking(uuid) from public, anon, authenticated;

create function public.reset_user_transactions(p_expected_user_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid(); reversal record; deleted integer;
begin
  if owner is null or owner is distinct from p_expected_user_id then
    raise exception 'Your session changed. Sign in and try again.';
  end if;
  lock table public.document_imports in share row exclusive mode;
  perform 1 from public.bank_transactions where user_id = owner for update;
  perform 1 from public.quick_transactions where user_id = owner for update;
  for reversal in
    select account_id, sum(amount) as effect from (
      select balance_account_id as account_id,
        case when transaction_type = 'income' then amount else -amount end as amount
        from public.quick_transactions where user_id = owner and balance_account_id is not null
      union all
      select balance_account_id,
        case when direction = 'credit' then amount else -amount end
        from public.bank_transactions where user_id = owner and balance_account_id is not null
    ) entries group by account_id order by account_id
  loop
    perform public.adjust_transaction_bank_balance(owner, reversal.account_id, -reversal.effect);
  end loop;
  insert into public.bank_balance_reset_guard(backend_id, transaction_id, user_id)
    values (pg_catalog.pg_backend_pid(), pg_catalog.txid_current(), owner);
  deleted := public.reset_user_transactions_before_bank_tracking(p_expected_user_id);
  delete from public.bank_balance_reset_guard
    where backend_id = pg_catalog.pg_backend_pid() and transaction_id = pg_catalog.txid_current()
      and user_id = owner;
  return deleted;
end;
$$;
revoke all on function public.reset_user_transactions(uuid) from public, anon;
grant execute on function public.reset_user_transactions(uuid) to authenticated;

alter function public.reset_financial_data(uuid) rename to reset_financial_data_before_bank_tracking;
revoke all on function public.reset_financial_data_before_bank_tracking(uuid) from public, anon, authenticated;

create function public.reset_financial_data(p_expected_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := auth.uid();
begin
  if owner is null or owner is distinct from p_expected_user_id then
    raise exception 'Your session changed. Sign in and try again.' using errcode = '28000';
  end if;
  lock table public.document_imports, public.document_account_bindings,
    public.financial_goals, public.financial_accounts, public.investment_holdings,
    public.retirement_accounts, public.liabilities, public.protection_policies,
    public.goal_assets, public.asset_allocations, public.goal_contributions,
    public.bank_transactions, public.quick_transactions, public.monthly_cashflow,
    public.monthly_net_worth_snapshots, public.financial_health_snapshots,
    public.duplicate_groups, public.duplicate_entries, public.reconciliation_audit
    in share row exclusive mode;
  insert into public.bank_balance_reset_guard(backend_id, transaction_id, user_id)
    values (pg_catalog.pg_backend_pid(), pg_catalog.txid_current(), owner);
  perform public.reset_financial_data_before_bank_tracking(p_expected_user_id);
  delete from public.bank_balance_reset_guard
    where backend_id = pg_catalog.pg_backend_pid() and transaction_id = pg_catalog.txid_current()
      and user_id = owner;
end;
$$;
revoke all on function public.reset_financial_data(uuid) from public, anon;
grant execute on function public.reset_financial_data(uuid) to authenticated;
