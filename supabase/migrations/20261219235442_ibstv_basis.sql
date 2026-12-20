-- IBStv: accounts, versleutelde afspeellijsten, apparaten, voortgang, abonnementen, tv koppelen, beheer.
-- Afspeellijsten zijn in de browser/app versleuteld; de database bewaart alleen ingepakte sleutels en versleutelde tekst.

create table public.app_settings (
  id int primary key default 1 check (id = 1),
  price_month numeric(8,2) not null default 4.99,
  price_year numeric(8,2) not null default 49.99,
  trial_days int not null default 7 check (trial_days >= 0)
);
insert into public.app_settings default values;

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  key_pw jsonb,          -- datasleutel, ingepakt met het wachtwoord
  key_rc jsonb,          -- datasleutel, ingepakt met de herstelcode
  blocked boolean not null default false
);

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'trial' check (status in ('trial','active','canceled','expired')),
  plan text check (plan in ('month','year')),
  trial_until timestamptz,
  renews_at timestamptz,
  price numeric(8,2),
  provider text,
  provider_customer text,
  provider_subscription text,
  updated_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  number text not null,
  amount numeric(8,2) not null,
  plan text,
  paid_at timestamptz not null default now(),
  refunded boolean not null default false,
  provider_ref text
);
create index on public.invoices(user_id);

create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  box jsonb not null,    -- versleuteld: {iv, ct}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.playlists(user_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index on public.devices(user_id);

create table public.progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null check (char_length(item_key) <= 200),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, item_key)
);

create table public.user_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  favorites jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Tv koppelen: de tv maakt een code met een publieke sleutel; de telefoon bevestigt en geeft de datasleutel ingepakt voor die tv
create table public.tv_pairings (
  code text primary key,
  poll_secret_hash text not null,
  device_name text not null default 'Tv',
  tv_public_key jsonb,
  user_id uuid references auth.users(id) on delete cascade,
  wrapped_key jsonb,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

-- ---------- Hulpfuncties ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.admins where user_id = auth.uid());
$$;

-- Nieuw account: profiel, proefperiode en lege staat
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  select trial_days into d from public.app_settings where id = 1;
  insert into public.profiles(id, email) values (new.id, coalesce(new.email, ''));
  insert into public.subscriptions(user_id, status, trial_until) values (new.id, 'trial', now() + make_interval(days => coalesce(d, 7)));
  insert into public.user_state(user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- E-mailadres in het profiel gelijk houden met het account
create or replace function public.handle_user_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email after update of email on auth.users for each row execute function public.handle_user_email();

-- Een klant mag zijn eigen 'blocked' niet wijzigen
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.blocked := old.blocked; new.email := old.email; new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_profile();

-- Proefperiode die voorbij is telt als verlopen
create or replace view public.my_subscription with (security_invoker = true) as
  select user_id, case when status = 'trial' and trial_until < now() then 'expired' else status end as status,
         plan, trial_until, renews_at, price from public.subscriptions;

-- ---------- Beveiliging (RLS) ----------
alter table public.app_settings enable row level security;
alter table public.admins enable row level security;
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.playlists enable row level security;
alter table public.devices enable row level security;
alter table public.progress enable row level security;
alter table public.user_state enable row level security;
alter table public.tv_pairings enable row level security;   -- alleen via functies hieronder

create policy "iedereen leest prijzen" on public.app_settings for select using (true);
create policy "beheer wijzigt prijzen" on public.app_settings for update using (public.is_admin()) with check (public.is_admin());
create policy "beheer ziet beheerders" on public.admins for select using (public.is_admin() or user_id = auth.uid());

create policy "eigen profiel lezen" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "eigen profiel wijzigen" on public.profiles for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

create policy "eigen abonnement lezen" on public.subscriptions for select using (user_id = auth.uid() or public.is_admin());
create policy "eigen facturen lezen" on public.invoices for select using (user_id = auth.uid() or public.is_admin());

create policy "eigen afspeellijsten" on public.playlists for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "beheer ziet namen afspeellijsten" on public.playlists for select using (public.is_admin());

create policy "eigen apparaten" on public.devices for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "beheer ziet apparaten" on public.devices for select using (public.is_admin());

create policy "eigen voortgang" on public.progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "eigen staat" on public.user_state for all using (user_id = auth.uid()) with check (user_id = auth.uid());
