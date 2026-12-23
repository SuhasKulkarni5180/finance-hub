alter table public.profiles
  add column onboarding_completed_at timestamptz;

insert into public.profiles (id, display_name)
select id, left(nullif(raw_user_meta_data ->> 'display_name', ''), 100)
from auth.users
on conflict (id) do nothing;

grant update (onboarding_completed_at) on public.profiles to authenticated;
