do $$
declare category_constraint text;
begin
  select conname into strict category_constraint
  from pg_catalog.pg_constraint
  where conrelid = 'public.quick_transactions'::regclass
    and contype = 'c'
    and pg_catalog.pg_get_constraintdef(oid) like '%personal_expenses%'
    and pg_catalog.pg_get_constraintdef(oid) like '%other_income%';
  execute format('alter table public.quick_transactions drop constraint %I', category_constraint);
end;
$$;

alter table public.quick_transactions add constraint quick_transactions_category_check check (
  (transaction_type = 'expense' and category in ('rent','groceries','personal_expenses','fuel','car_maintenance','eating_out','entertainment','insurance','medical','education','utilities','travel'))
  or (transaction_type = 'investment' and category in ('sip','mutual_fund','stock','ppf','epf','nps','fd','rd','gold'))
  or (transaction_type = 'protection' and category in ('health_insurance','term_insurance','vehicle_insurance','home_insurance','personal_accident_insurance'))
  or (transaction_type = 'liability' and category in ('home_loan','vehicle_loan','personal_loan','education_loan','credit_card_emi','mobile_emi'))
  or (transaction_type = 'income' and category in ('salary','bonus','incentive','interest_income','rental_income','other_income'))
);
