create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  financial_account_id uuid,
  account_label text not null check (char_length(account_label) between 1 and 120),
  transaction_date date not null,
  description text not null check (char_length(description) between 1 and 500),
  reference text check (reference is null or char_length(reference) <= 100),
  direction text not null check (direction in ('debit', 'credit')),
  amount numeric(18, 2) not null check (amount > 0),
  category text not null default 'uncategorized' check (category in (
    'salary_income', 'refunds', 'groceries', 'dining', 'transport', 'housing',
    'utilities', 'healthcare', 'shopping', 'education', 'entertainment', 'travel',
    'investments', 'fees', 'cash_withdrawal', 'transfers', 'other', 'uncategorized'
  )),
  dedupe_key text not null check (dedupe_key ~ '^[0-9a-f]{64}$'),
  imported_at timestamptz not null default now(),
  unique (user_id, dedupe_key),
  foreign key (user_id, financial_account_id)
    references public.financial_accounts (user_id, id)
    on delete set null (financial_account_id)
);

create index bank_transactions_user_date_idx
  on public.bank_transactions (user_id, transaction_date desc);

alter table public.bank_transactions enable row level security;

create policy "Users can manage their own bank transactions"
  on public.bank_transactions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.bank_transactions from anon, public;
grant select, insert, update, delete on public.bank_transactions to authenticated;
