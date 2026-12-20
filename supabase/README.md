# IBStv-achterkant (Supabase)

Project `ibstv` (ref `amhemszydmerwqspvomc`, regio Frankfurt). De bestanden in `migrations/` staan al in de database;
ze staan hier als naslag. Nieuwe wijzigingen gaan als nieuwe migratie.

- Afspeellijsten worden in de browser/app versleuteld. De database bewaart alleen ingepakte sleutels (`profiles.key_pw`, `key_rc`) en versleutelde tekst (`playlists.box`).
- Iedere tabel heeft beveiligingsregels (RLS): een klant ziet alleen zijn eigen gegevens; beheerders (tabel `admins`) zien klantgegevens, maar nooit de inhoud van afspeellijsten.
- Beheerder maken: in de SQL-editor `insert into public.admins(user_id) select id from auth.users where email = '...';`
- Geheime sleutels (service_role, Stripe/Mollie) komen nooit in deze repo of in de site.
