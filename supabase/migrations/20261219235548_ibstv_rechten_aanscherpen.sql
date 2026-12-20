-- Triggerfuncties hoeven niet via de API aangeroepen te worden
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_email() from public, anon, authenticated;
revoke execute on function public.protect_profile() from public, anon, authenticated;
-- is_admin alleen voor ingelogde gebruikers (nodig voor de beveiligingsregels)
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
-- create_tv_pairing en poll_tv_pairing blijven bewust openbaar: een tv is nog niet ingelogd.
-- tv_pairings heeft bewust geen policies: alleen bereikbaar via de functies.
comment on table public.tv_pairings is 'Alleen bereikbaar via create/get/confirm/poll_tv_pairing (security definer).';
