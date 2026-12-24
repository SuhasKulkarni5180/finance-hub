create function public.bank_account_has_statement_history(p_owner uuid, p_id uuid, p_name text, p_provider text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.bank_transactions t
    where t.user_id = p_owner and (t.financial_account_id = p_id
      or (t.financial_account_id is null and lower(trim(t.account_label)) = lower(trim(p_name))))
  ) or exists (
    select 1 from public.document_account_bindings b
    where b.user_id = p_owner and (
      b.account_key in ('bank-id:' || p_id::text, 'bank-label:' || lower(trim(p_name)))
      or (lower(b.institution) = lower(coalesce(nullif(trim(p_provider), ''), regexp_replace(p_name, ' - [0-9]{4}$', '')))
        and p_name ~ ' - [0-9]{4}$' and b.account_suffix = right(p_name, 4))
    )
  ) or exists (
    select 1 from public.document_imports i
    where i.user_id = p_owner and i.document_kind = 'bank'
      and i.account_key in ('bank-id:' || p_id::text, 'bank-label:' || lower(trim(p_name)))
  );
$$;
revoke all on function public.bank_account_has_statement_history(uuid, uuid, text, text) from public, anon, authenticated;

create function public.update_manual_bank_account(
  p_id uuid, p_institution text, p_suffix text, p_balance numeric, p_expected_balance numeric, p_expected_name text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  account public.financial_accounts%rowtype;
  account_name text;
begin
  if owner_id is null then raise exception 'Sign in to manage bank accounts.'; end if;
  if p_institution is null or char_length(trim(p_institution)) not between 1 and 110
      or p_suffix is null or p_suffix !~ '^[0-9]{4}$' then
    raise exception 'Choose a bank and enter the last four digits of the account.';
  end if;
  if p_balance is null or p_balance = 'NaN'::numeric or p_balance < 0
      or p_balance <> trunc(p_balance, 2) or p_balance >= 10000000000000000 then
    raise exception 'Enter a valid balance with at most two decimal places.';
  end if;
  account_name := trim(p_institution) || ' - ' || p_suffix;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  select * into account from public.financial_accounts
    where id = p_id and user_id = owner_id and balance_type = 'asset'
      and account_type in ('bank', 'savings_account', 'current_account') for update;
  if not found or account.name is distinct from p_expected_name
      or account.balance is distinct from p_expected_balance then
    raise exception 'The account or its balance changed. Refresh and try again.';
  end if;
  if exists (select 1 from public.financial_accounts
      where user_id = owner_id and account_type in ('bank', 'savings_account', 'current_account')
        and lower(trim(name)) = lower(account_name) and id <> p_id) then
    raise exception 'A bank account with this bank and last four digits already exists.';
  end if;
  if account.name is distinct from account_name
      and public.bank_account_has_statement_history(owner_id, p_id, account.name, account.provider) then
    raise exception 'Bank and account digits cannot be changed after statement verification or import. You can still edit the balance.';
  end if;
  update public.financial_accounts set name = account_name, provider = trim(p_institution), balance = p_balance
    where id = p_id and user_id = owner_id;
end;
$$;
revoke all on function public.update_manual_bank_account(uuid, text, text, numeric, numeric, text) from public, anon;
grant execute on function public.update_manual_bank_account(uuid, text, text, numeric, numeric, text) to authenticated;

create function public.delete_manual_bank_account(p_id uuid, p_expected_name text, p_expected_balance numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  account public.financial_accounts%rowtype;
begin
  if owner_id is null then raise exception 'Sign in to manage bank accounts.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  select * into account from public.financial_accounts
    where id = p_id and user_id = owner_id and balance_type = 'asset'
      and account_type in ('bank', 'savings_account', 'current_account') for update;
  if not found or account.name is distinct from p_expected_name
      or account.balance is distinct from p_expected_balance then
    raise exception 'The account or its balance changed. Refresh and try again.';
  end if;
  perform 1 from public.goal_assets
    where user_id = owner_id and financial_account_id = p_id for update;
  if public.bank_account_has_statement_history(owner_id, p_id, account.name, account.provider)
      or exists (select 1 from public.quick_transactions where user_id = owner_id and salary_account_id = p_id)
      or exists (select 1 from public.bank_transactions where user_id = owner_id and investment_account_id = p_id)
      or exists (select 1 from public.goal_assets g join public.asset_allocations a
        on a.user_id = g.user_id and a.goal_asset_id = g.id
        where g.user_id = owner_id and g.financial_account_id = p_id)
      or exists (select 1 from public.investment_holdings where user_id = owner_id and financial_account_id = p_id)
      or exists (select 1 from public.liabilities where user_id = owner_id and source_financial_account_id = p_id) then
    raise exception 'This account cannot be deleted while linked to transactions, goals, investments or document history.';
  end if;
  delete from public.financial_accounts where id = p_id and user_id = owner_id;
end;
$$;
revoke all on function public.delete_manual_bank_account(uuid, text, numeric) from public, anon;
grant execute on function public.delete_manual_bank_account(uuid, text, numeric) to authenticated;

create function public.guard_bank_document_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare account public.financial_accounts%rowtype;
begin
  if new.account_key like 'bank-id:%' then
    select * into account from public.financial_accounts
      where user_id = new.user_id and id::text = substring(new.account_key from 9)
        and balance_type = 'asset' and account_type in ('bank', 'savings_account', 'current_account')
      for key share;
    if not found then raise exception 'The selected bank account is no longer available.'; end if;
    if tg_table_name = 'document_account_bindings' then
      if lower(account.name) <> lower(new.institution || ' - ' || new.account_suffix)
          or (nullif(trim(account.provider), '') is not null and lower(trim(account.provider)) <> lower(new.institution)) then
        raise exception 'The selected bank account changed. Scan the statement again.';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_bank_document_account() from public, anon, authenticated;
create trigger document_bindings_guard_bank_account
  before insert or update of account_key, institution, account_suffix on public.document_account_bindings
  for each row execute function public.guard_bank_document_account();
create trigger document_imports_guard_bank_account
  before insert or update of account_key on public.document_imports
  for each row execute function public.guard_bank_document_account();
