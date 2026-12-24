-- Migration: Expand liability categories with detailed subcategories
-- This migration updates the liability category constraint to support 19 new categories
-- organized into 5 main groups: Secured Loans, Unsecured Loans, Revolving Credit, 
-- Personal Borrowings, and Other Payables

-- Step 1: Temporarily disable foreign key constraints to allow table recreation
-- Drop dependent foreign keys and policies
drop policy if exists "Users can manage their own liabilities" on public.liabilities;
drop trigger if exists liabilities_set_updated_at on public.liabilities;

-- Drop foreign key constraint from bank_transactions
alter table public.bank_transactions drop constraint if exists bank_transactions_user_liability_fkey;

-- Save existing data
create temporary table liabilities_backup as
select * from public.liabilities;

-- Drop the table
drop table public.liabilities;

-- Step 2: Recreate table with expanded category constraint
create table public.liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in (
    -- 🏠 Secured Loans (5)
    'home_loan',
    'vehicle_loan',
    'gold_loan',
    'loan_against_property',
    'loan_against_investments',
    -- 💳 Unsecured Loans (4)
    'personal_loan',
    'education_loan',
    'consumer_durable_loan',
    'bnpl',
    -- 💰 Revolving Credit (4)
    'credit_card_outstanding',
    'credit_card_emi',
    'overdraft',
    'line_of_credit',
    -- 👥 Personal Borrowings (2)
    'family_friends_loan',
    'employer_advance',
    -- 📋 Other Payables (3)
    'unpaid_bills',
    'taxes_payable',
    'other_dues'
  )),
  name text not null check (char_length(name) between 1 and 120),
  original_loan_amount numeric(18, 2) not null check (original_loan_amount >= 0),
  outstanding_principal numeric(18, 2) not null check (outstanding_principal >= 0),
  emi_amount numeric(18, 2) not null default 0 check (emi_amount >= 0),
  interest_rate numeric(7, 4) not null default 0 check (interest_rate >= 0 and interest_rate <= 100),
  remaining_tenure_months integer not null default 0 check (remaining_tenure_months >= 0),
  next_due_date date,
  source_financial_account_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, source_financial_account_id),
  check (outstanding_principal <= original_loan_amount),
  foreign key (user_id, source_financial_account_id)
    references public.financial_accounts (user_id, id)
    on delete set null (source_financial_account_id)
);

-- Step 3: Restore data with category mapping
-- Map old categories to new ones:
-- house_loan -> home_loan
-- car_loan -> vehicle_loan
-- phone_emi -> credit_card_emi
-- other_loans -> other_dues
insert into public.liabilities
select 
  id,
  user_id,
  case 
    when category = 'house_loan' then 'home_loan'
    when category = 'car_loan' then 'vehicle_loan'
    when category = 'phone_emi' then 'credit_card_emi'
    when category = 'other_loans' then 'other_dues'
    else category
  end as category,
  name,
  original_loan_amount,
  outstanding_principal,
  emi_amount,
  interest_rate,
  remaining_tenure_months,
  next_due_date,
  source_financial_account_id,
  created_at,
  updated_at
from liabilities_backup;

-- Step 4: Recreate the foreign key constraint in bank_transactions
alter table public.bank_transactions 
  add constraint bank_transactions_user_liability_fkey 
    foreign key (user_id, liability_id) 
    references public.liabilities (user_id, id) 
    on delete set null;

-- Step 5: Recreate indices
create index if not exists liabilities_user_due_date_idx
  on public.liabilities (user_id, next_due_date);

-- Step 6: Recreate trigger for updated_at
create trigger liabilities_set_updated_at
  before update on public.liabilities
  for each row
  execute function set_updated_at();

-- Step 7: Enable RLS and recreate policies
alter table public.liabilities enable row level security;

create policy "Users can manage their own liabilities"
  on public.liabilities for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Step 8: Grant permissions
revoke all on public.liabilities from anon, public;
grant select, insert, update, delete
  on public.liabilities
  to authenticated;

-- Clean up temporary table
drop table liabilities_backup;
