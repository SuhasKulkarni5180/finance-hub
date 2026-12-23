alter table public.protection_policies
  drop constraint protection_policies_category_check,
  add constraint protection_policies_category_check check (category in (
    'health_insurance', 'term_insurance', 'life_insurance', 'corporate_health_insurance',
    'car_insurance', 'bike_insurance'
  ));

alter table public.bank_transactions
  drop constraint bank_transactions_protection_category_check,
  add constraint bank_transactions_protection_category_check check (
    protection_category is null or protection_category in (
      'health_insurance', 'term_insurance', 'life_insurance', 'corporate_health_insurance',
      'car_insurance', 'bike_insurance'
    )
  );
