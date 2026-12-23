alter table public.quick_transactions
  add column statement_transaction_id uuid,
  add constraint quick_transactions_statement_unique unique (user_id, statement_transaction_id),
  add constraint quick_transactions_statement_owner_fkey
    foreign key (user_id, statement_transaction_id)
    references public.bank_transactions (user_id, id) on delete set null (statement_transaction_id);

revoke insert on public.quick_transactions from authenticated;
grant insert (user_id, transaction_date, budget_month, amount, transaction_type, category, subcategory, note, goal_id)
  on public.quick_transactions to authenticated;

create function public.link_quick_statement(p_quick_id uuid, p_statement_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  quick public.quick_transactions%rowtype;
  statement public.bank_transactions%rowtype;
  expected_type text;
begin
  if owner is null then raise exception 'Authentication is required.'; end if;
  select * into statement from public.bank_transactions
    where user_id = owner and id = p_statement_id for update;
  if not found then raise exception 'Statement transaction not found.'; end if;
  select * into quick from public.quick_transactions
    where user_id = owner and id = p_quick_id for update;
  if not found or quick.statement_transaction_id is not null then
    raise exception 'Unmatched quick transaction not found.';
  end if;
  expected_type := case when quick.transaction_type = 'liability' then 'emi' else quick.transaction_type end;
  if quick.amount <> statement.amount or quick.transaction_date <> statement.transaction_date
    or statement.direction <> (case when quick.transaction_type = 'income' then 'credit' else 'debit' end)
    or statement.transaction_classification <> expected_type then
    raise exception 'The transaction date, amount, or type no longer matches.';
  end if;
  update public.quick_transactions set statement_transaction_id = statement.id
    where user_id = owner and id = quick.id;
end;
$$;
revoke all on function public.link_quick_statement(uuid, uuid) from public, anon;
grant execute on function public.link_quick_statement(uuid, uuid) to authenticated;

create function public.unlink_quick_statement(p_quick_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required.'; end if;
  update public.quick_transactions set statement_transaction_id = null
    where user_id = auth.uid() and id = p_quick_id and statement_transaction_id is not null;
  if not found then raise exception 'Linked quick transaction not found.'; end if;
end;
$$;
revoke all on function public.unlink_quick_statement(uuid) from public, anon;
grant execute on function public.unlink_quick_statement(uuid) to authenticated;

create function public.unlink_changed_quick_statement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.quick_transactions quick set statement_transaction_id = null
    where quick.user_id = new.user_id and quick.statement_transaction_id = new.id
      and (quick.amount <> new.amount or quick.transaction_date <> new.transaction_date
        or new.direction <> (case when quick.transaction_type = 'income' then 'credit' else 'debit' end)
        or new.transaction_classification <> (case when quick.transaction_type = 'liability' then 'emi' else quick.transaction_type end));
  return new;
end;
$$;
revoke all on function public.unlink_changed_quick_statement() from public, anon, authenticated;
create trigger bank_transactions_unlink_changed_quick
  after update of transaction_date, amount, direction, transaction_classification on public.bank_transactions
  for each row execute function public.unlink_changed_quick_statement();
