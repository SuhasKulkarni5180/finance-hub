alter table public.protection_policies
  add column premium_frequency text check (
    premium_frequency in ('monthly', 'quarterly', 'half_yearly', 'yearly', 'one_time')
  ),
  add column vehicle_coverage_type text check (
    vehicle_coverage_type in ('third_party', 'own_damage', 'comprehensive')
  ),
  add column insured_declared_value numeric(18, 2) check (insured_declared_value >= 0),
  alter column coverage_amount drop not null;

alter table public.protection_policies
  add constraint protection_vehicle_type_category_check check (
    vehicle_coverage_type is null or category in ('car_insurance', 'bike_insurance')
  ),
  add constraint protection_nonvehicle_coverage_check check (
    category in ('car_insurance', 'bike_insurance')
    or (coverage_amount is not null and insured_declared_value is null)
  ),
  add constraint protection_third_party_coverage_check check (
    vehicle_coverage_type is distinct from 'third_party'
    or (coverage_amount is null and insured_declared_value is null)
  ),
  add constraint protection_vehicle_idv_check check (
    vehicle_coverage_type is null
    or vehicle_coverage_type = 'third_party'
    or (insured_declared_value is not null and coverage_amount is null)
  );
