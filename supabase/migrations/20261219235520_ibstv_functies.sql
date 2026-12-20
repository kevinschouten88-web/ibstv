-- ---------- Klant ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- Tv koppelen ----------
create or replace function public.create_tv_pairing(p_device_name text, p_tv_public_key jsonb, p_poll_secret text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  if char_length(coalesce(p_poll_secret, '')) < 24 then raise exception 'Ongeldig geheim'; end if;
  delete from public.tv_pairings where created_at < now() - interval '1 day';
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    c := substr(c, 1, 3) || '-' || substr(c, 4, 3);
    exit when not exists(select 1 from public.tv_pairings where code = c);
  end loop;
  insert into public.tv_pairings(code, poll_secret_hash, device_name, tv_public_key)
    values (c, encode(digest(p_poll_secret, 'sha256'), 'hex'), left(coalesce(nullif(p_device_name, ''), 'Tv'), 80), p_tv_public_key);
  return c;
end $$;
grant execute on function public.create_tv_pairing(text, jsonb, text) to anon, authenticated;

create or replace function public.get_tv_pairing(p_code text)
returns table(code text, device_name text, tv_public_key jsonb, created_at timestamptz)
language sql security definer set search_path = public as $$
  select t.code, t.device_name, t.tv_public_key, t.created_at from public.tv_pairings t
  where t.code = upper(p_code) and t.confirmed_at is null and t.created_at > now() - interval '15 minutes' and auth.uid() is not null;
$$;
revoke all on function public.get_tv_pairing(text) from public, anon;
grant execute on function public.get_tv_pairing(text) to authenticated;

create or replace function public.confirm_tv_pairing(p_code text, p_wrapped_key jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare dn text;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  update public.tv_pairings set user_id = auth.uid(), wrapped_key = p_wrapped_key, confirmed_at = now()
    where code = upper(p_code) and confirmed_at is null and created_at > now() - interval '15 minutes'
    returning device_name into dn;
  if dn is null then raise exception 'Deze code is niet (meer) geldig. Vraag op de tv een nieuwe code.'; end if;
end $$;
revoke all on function public.confirm_tv_pairing(text, jsonb) from public, anon;
grant execute on function public.confirm_tv_pairing(text, jsonb) to authenticated;

-- De tv vraagt met zijn geheim of hij bevestigd is (het inloggen zelf regelt straks een Edge Function)
create or replace function public.poll_tv_pairing(p_code text, p_poll_secret text)
returns table(confirmed boolean, wrapped_key jsonb)
language sql security definer set search_path = public, extensions as $$
  select t.confirmed_at is not null, t.wrapped_key from public.tv_pairings t
  where t.code = upper(p_code) and t.poll_secret_hash = encode(digest(p_poll_secret, 'sha256'), 'hex')
    and t.created_at > now() - interval '30 minutes';
$$;
grant execute on function public.poll_tv_pairing(text, text) to anon, authenticated;

-- ---------- Beheer ----------
create or replace function public.admin_users()
returns table(id uuid, email text, created_at timestamptz, blocked boolean, status text, plan text, trial_until timestamptz,
              renews_at timestamptz, price numeric, devices bigint, playlists bigint, last_seen timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Alleen voor beheerders'; end if;
  return query
  select p.id, p.email, p.created_at, p.blocked,
         case when s.status = 'trial' and s.trial_until < now() then 'expired' else s.status end,
         s.plan, s.trial_until, s.renews_at, s.price,
         (select count(*) from public.devices d where d.user_id = p.id),
         (select count(*) from public.playlists l where l.user_id = p.id),
         greatest(p.created_at, (select max(d.last_seen) from public.devices d where d.user_id = p.id))
  from public.profiles p left join public.subscriptions s on s.user_id = p.id
  order by p.created_at desc;
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

create or replace function public.admin_action(p_user uuid, p_action text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'Alleen voor beheerders'; end if;
  if p_action = 'trial7' then
    update public.subscriptions set status = 'trial', plan = null,
      trial_until = greatest(now(), coalesce(trial_until, now())) + interval '7 days', updated_at = now() where user_id = p_user;
  elsif p_action = 'month' then
    update public.subscriptions set
      renews_at = case when status in ('active','canceled') then renews_at + interval '30 days' else renews_at end,
      trial_until = case when status in ('active','canceled') then trial_until else greatest(now(), coalesce(trial_until, now())) + interval '30 days' end,
      status = case when status in ('active','canceled') then status else 'trial' end,
      updated_at = now() where user_id = p_user;
  elsif p_action = 'block' then
    update public.profiles set blocked = true where id = p_user;
    update auth.users set banned_until = 'infinity' where id = p_user;
  elsif p_action = 'unblock' then
    update public.profiles set blocked = false where id = p_user;
    update auth.users set banned_until = null where id = p_user;
  elsif p_action = 'cancel' then
    update public.subscriptions set status = 'canceled', updated_at = now() where user_id = p_user and status = 'active';
  elsif p_action = 'delete' then
    delete from auth.users where id = p_user;
  else
    raise exception 'Onbekende actie';
  end if;
end $$;
revoke all on function public.admin_action(uuid, text) from public, anon;
grant execute on function public.admin_action(uuid, text) to authenticated;
