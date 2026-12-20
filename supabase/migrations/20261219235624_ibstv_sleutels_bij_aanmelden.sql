-- De ingepakte sleutels komen bij het aanmelden mee (de klant is dan nog niet ingelogd als e-mailbevestiging aan staat)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int; m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  select trial_days into d from public.app_settings where id = 1;
  insert into public.profiles(id, email, key_pw, key_rc) values (new.id, coalesce(new.email, ''), m->'key_pw', m->'key_rc');
  insert into public.subscriptions(user_id, status, trial_until) values (new.id, 'trial', now() + make_interval(days => coalesce(d, 7)));
  insert into public.user_state(user_id) values (new.id);
  -- de sleutels niet ook nog in de gebruikersgegevens laten staan
  update auth.users set raw_user_meta_data = m - 'key_pw' - 'key_rc' where id = new.id;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
