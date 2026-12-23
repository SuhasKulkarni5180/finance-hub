create function public.require_new_quick_transaction_note()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.note is null or new.note !~ '[^[:space:]]' then
    raise exception 'Enter a note for the transaction.';
  end if;
  return new;
end;
$$;

create trigger quick_transactions_require_note
  before insert or update of note on public.quick_transactions
  for each row execute function public.require_new_quick_transaction_note();
