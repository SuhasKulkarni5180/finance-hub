-- WhatsApp capture data is removed permanently by this migration.
drop table if exists public.whatsapp_rejected_matches;
drop table if exists public.whatsapp_captures;
drop table if exists public.whatsapp_rate_receipts;
drop table if exists public.whatsapp_rate_limits;
drop table if exists public.whatsapp_inbox;
drop table if exists public.whatsapp_sessions;
drop table if exists public.whatsapp_link_codes;
drop table if exists public.whatsapp_links;
drop function if exists public.reset_deleted_whatsapp_statement();
drop function if exists public.reserve_whatsapp_sender(text, text);
drop function if exists public.redeem_whatsapp_link(text, text, text);
drop function if exists public.disconnect_whatsapp(uuid);
drop function if exists public.process_whatsapp_capture(text, text, bigint, jsonb, jsonb, jsonb, text);
drop function if exists public.reconcile_whatsapp_capture(uuid, uuid, text, integer);
drop function if exists public.unlink_whatsapp_capture(uuid);

create table public.quick_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_date date not null,
  budget_month date,
  amount numeric(18, 2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  transaction_type text not null,
  category text not null,
  subcategory text,
  note text check (note is null or char_length(note) <= 500),
  goal_id uuid,
  created_at timestamptz not null default now(),
  foreign key (user_id, goal_id) references public.financial_goals(user_id, id) on delete set null (goal_id),
  check (goal_id is null or transaction_type = 'investment'),
  check (subcategory is null
    or (transaction_type = 'expense' and category = 'fuel' and subcategory in ('petrol','diesel','electric'))
    or (transaction_type = 'protection' and category = 'vehicle_insurance' and subcategory in ('car','bike'))),
  check ((transaction_type = 'income' and category = 'salary' and budget_month is not null
      and extract(day from budget_month) = 1)
    or (not (transaction_type = 'income' and category = 'salary') and budget_month is null)),
  check (
    (transaction_type = 'expense' and category in ('rent','groceries','personal_expenses','fuel','entertainment','insurance','medical','education','utilities','travel'))
    or (transaction_type = 'investment' and category in ('sip','mutual_fund','stock','ppf','epf','nps','fd','rd','gold'))
    or (transaction_type = 'protection' and category in ('health_insurance','term_insurance','vehicle_insurance','home_insurance','personal_accident_insurance'))
    or (transaction_type = 'liability' and category in ('home_loan','vehicle_loan','personal_loan','education_loan','credit_card_emi','mobile_emi'))
    or (transaction_type = 'income' and category in ('salary','bonus','incentive','interest_income','rental_income','other_income'))
  )
);
create index quick_transactions_user_date_idx on public.quick_transactions (user_id, transaction_date desc);
alter table public.quick_transactions enable row level security;
create policy "Users manage their quick transactions" on public.quick_transactions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.quick_transactions from public, anon, authenticated;
grant select, insert, delete on public.quick_transactions to authenticated;

create function public.delete_all_user_transactions()
returns integer language plpgsql security invoker set search_path = '' as $$
declare owner uuid := auth.uid(); bank_count integer; quick_count integer;
begin
  if owner is null then raise exception 'Authentication is required.'; end if;
  delete from public.bank_transactions where user_id = owner;
  get diagnostics bank_count = row_count;
  delete from public.quick_transactions where user_id = owner;
  get diagnostics quick_count = row_count;
  return bank_count + quick_count;
end;
$$;
revoke all on function public.delete_all_user_transactions() from public, anon;
grant execute on function public.delete_all_user_transactions() to authenticated;
