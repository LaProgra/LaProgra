alter table public.profiles
  drop constraint if exists profiles_activity_palette_check;

alter table public.profiles
  add constraint profiles_activity_palette_range_check
  check (activity_palette between 0 and 4);
