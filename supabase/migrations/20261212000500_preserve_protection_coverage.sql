alter table public.protection_policies
  drop constraint if exists protection_third_party_coverage_check,
  drop constraint if exists protection_vehicle_idv_check;

alter table public.protection_policies
  add constraint protection_vehicle_idv_check check (
    vehicle_coverage_type is null
    or vehicle_coverage_type = 'third_party'
    or insured_declared_value is not null
  );
