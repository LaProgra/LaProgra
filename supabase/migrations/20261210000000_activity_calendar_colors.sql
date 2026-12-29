alter table public.profiles
  add column if not exists activity_palette smallint not null default 0
    check (activity_palette between 0 and 4),
  add column if not exists friend_activity_colors jsonb not null default '{}'::jsonb
    check (jsonb_typeof(friend_activity_colors) = 'object');
