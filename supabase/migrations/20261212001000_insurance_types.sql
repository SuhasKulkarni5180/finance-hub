alter table public.protection_policies
  add column insurance_type text,
  add constraint protection_policies_insurance_type_check check (
    insurance_type is null or insurance_type in (
      'health_insurance', 'corporate_health_insurance', 'family_floater_health_insurance',
      'senior_citizen_health_insurance', 'critical_illness_insurance',
      'personal_accident_insurance', 'disability_insurance', 'term_insurance',
      'corporate_term_insurance', 'life_insurance', 'corporate_life_insurance',
      'endowment_insurance', 'money_back_insurance', 'whole_life_insurance',
      'ulip_insurance', 'annuity_insurance', 'car_insurance', 'bike_insurance',
      'other_motor_insurance', 'travel_insurance', 'home_insurance',
      'property_insurance', 'crop_insurance', 'livestock_insurance',
      'pet_insurance', 'cyber_insurance', 'other_insurance'
    )
  );
