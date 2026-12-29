-- Supabase suele instalar pgcrypto en el esquema `extensions`. Las RPC del
-- PIN fijaban search_path solo a `public`, por lo que no podían resolver
-- digest() ni gen_random_bytes() allí.
alter function public.set_public_calendar_pin(text)
  set search_path = public, extensions, pg_temp;

alter function public.verify_public_calendar_pin(text, text, text)
  set search_path = public, extensions, pg_temp;
