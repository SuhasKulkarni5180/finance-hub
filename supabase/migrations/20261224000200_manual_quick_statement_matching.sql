create or replace function public.link_quick_statement(p_quick_id uuid, p_statement_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  quick public.quick_transactions%rowtype;
  statement public.bank_transactions%rowtype;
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
  update public.quick_transactions set statement_transaction_id = statement.id
    where user_id = owner and id = quick.id;
end;
$$;

create or replace function public.unlink_changed_quick_statement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (old.transaction_date, old.amount, old.direction, old.transaction_classification)
    is distinct from (new.transaction_date, new.amount, new.direction, new.transaction_classification) then
    update public.quick_transactions quick set statement_transaction_id = null
      where quick.user_id = new.user_id and quick.statement_transaction_id = new.id;
  end if;
  return new;
end;
$$;
