-- ============================================================
-- Rezervace místností — databázové schéma pro Supabase
-- Spusťte celé v Supabase dashboardu: SQL Editor -> New query -> Run
-- ============================================================

create extension if not exists "uuid-ossp";
create extension if not exists btree_gist;

-- ---------- Typy ----------
do $$ begin
  create type user_role as enum ('viewer', 'booker', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type room_type as enum ('meeting_room', 'space');
exception when duplicate_object then null; end $$;

-- ---------- Profily (1 řádek na přihlášeného uživatele) ----------
create table if not exists public.profiles (
  id uuid references auth.users(id) on delete cascade primary key,
  email text not null,
  full_name text,
  role user_role not null default 'viewer',
  monthly_hours_limit numeric, -- měkký limit hodin podle smlouvy, NULL = bez limitu
  created_at timestamptz not null default now()
);

-- Nový uživatel se přihlásí -> automaticky mu vznikne profil s rolí 'viewer'
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- Místnosti / prostory ----------
create table if not exists public.rooms (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  type room_type not null default 'meeting_room',
  description text,
  capacity int,
  pos_x numeric not null default 50, -- pozice na půdorysu, 0-100 %
  pos_y numeric not null default 50,
  created_at timestamptz not null default now()
);

-- ---------- Rezervace ----------
create table if not exists public.bookings (
  id uuid primary key default uuid_generate_v4(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  purpose text,
  -- Sdílené UUID pro všechny termíny jedné opakované rezervace (appka ho
  -- vygeneruje při vytvoření série) — umožňuje zrušit celou sérii jedním
  -- klikem. NULL u jednorázové rezervace.
  recurrence_group_id uuid,
  created_at timestamptz not null default now(),
  constraint valid_range check (ends_at > starts_at)
);

create index if not exists bookings_recurrence_group_id_idx
  on public.bookings (recurrence_group_id);

-- Databáze sama odmítne dvě překrývající se rezervace stejné místnosti
alter table public.bookings drop constraint if exists no_overlapping_bookings;
alter table public.bookings
  add constraint no_overlapping_bookings
  exclude using gist (
    room_id with =,
    tstzrange(starts_at, ends_at) with &&
  );

-- ---------- Skupiny místností (omezit, co která skupina lidí vidí) ----------
create table if not exists public.room_groups (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  created_at timestamptz not null default now()
);

-- Které místnosti/prostory patří do dané skupiny (co uvidí lidé v ní).
create table if not exists public.room_group_rooms (
  group_id uuid not null references public.room_groups(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  primary key (group_id, room_id)
);

-- NULL = bez omezení (vidí vše, jako dosud).
alter table public.profiles
  add column if not exists room_group_id uuid references public.room_groups(id) on delete set null;

-- ---------- Popisky na půdorysu (text bez rezervace, např. "Recepce") ----------
create table if not exists public.floorplan_labels (
  id uuid primary key default uuid_generate_v4(),
  text text not null,
  pos_x numeric not null default 50, -- pozice na půdorysu, 0-100 %
  pos_y numeric not null default 50,
  -- Které patro (viz lib/floors.ts ve appce) — NULL = nezařazeno.
  floor smallint,
  created_at timestamptz not null default now()
);

-- Ke kterému patru reálného půdorysu místnost patří — NULL = nezařazeno
-- (appka místnost ukáže v seznamech, ale na žádném půdorysu).
alter table public.rooms add column if not exists floor smallint;

-- Šířka/výška místnosti na půdorysu v % obrázku — NULL = appka ukáže
-- starou malou kartičku na jednom bodě (dokud ji admin na Půdorysu
-- neroztáhne úchytem do reálné velikosti dané místnosti).
alter table public.rooms add column if not exists pos_w numeric;
alter table public.rooms add column if not exists pos_h numeric;

-- Trvale obsazeno (jméno/firma) — když je vyplněné, appka místnost ukáže
-- jako obsazenou a nejde přes ni založit novou rezervaci. NULL/prázdné =
-- normálně volné k rezervaci jako dřív.
alter table public.rooms add column if not exists permanent_occupant text;

-- Otočit popisek místnosti na půdorysu o 90° (pro úzké/vysoké místnosti).
alter table public.rooms add column if not exists label_rotated boolean not null default false;

-- ---------- Pomocná funkce: role přihlášeného uživatele ----------
create or replace function public.current_role()
returns user_role as $$
  select role from public.profiles where id = auth.uid();
$$ language sql stable security definer set search_path = public;

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.bookings enable row level security;
alter table public.room_groups enable row level security;
alter table public.room_group_rooms enable row level security;
alter table public.floorplan_labels enable row level security;

-- Profily (e-maily, role, limity): každý jen svůj, admin všechny.
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    auth.uid() = id or public.current_role() = 'admin'
  );

-- Místnosti: náhled (Půdorys) je veřejný, i bez přihlášení; spravovat smí jen admin.
drop policy if exists "rooms_select" on public.rooms;
create policy "rooms_select" on public.rooms
  for select using (true);

drop policy if exists "rooms_admin_all" on public.rooms;
create policy "rooms_admin_all" on public.rooms
  for all using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- Rezervace přímo z tabulky: vlastní, admin všechny. Obsazenost pro
-- ostatní vrací funkce get_bookings bez jmen a účelu.
drop policy if exists "bookings_select" on public.bookings;
create policy "bookings_select" on public.bookings
  for select using (
    auth.uid() = user_id or public.current_role() = 'admin'
  );

-- Vytvořit rezervaci může jen booker/admin, a jen sám za sebe
drop policy if exists "bookings_insert" on public.bookings;
create policy "bookings_insert" on public.bookings
  for insert with check (
    auth.uid() = user_id
    and public.current_role() in ('booker', 'admin')
  );

-- Zrušit rezervaci může její autor, nebo admin za kohokoli
drop policy if exists "bookings_delete" on public.bookings;
create policy "bookings_delete" on public.bookings
  for delete using (
    auth.uid() = user_id or public.current_role() = 'admin'
  );

-- Upravit rezervaci (čas, místnost, popis) může její autor, nebo admin za
-- kohokoli — stejné právo jako u zrušení. Bez tohohle by appka sice tvářila,
-- že se přesun/úprava uložily (optimistický náhled v prohlížeči), ale
-- databáze by úpravu potichu odmítla a po přenačtení by se vrátil původní stav.
drop policy if exists "bookings_update" on public.bookings;
create policy "bookings_update" on public.bookings
  for update using (
    auth.uid() = user_id or public.current_role() = 'admin'
  )
  with check (
    auth.uid() = user_id or public.current_role() = 'admin'
  );

-- Náhled skupin je veřejný (appka podle nich filtruje, co komu ukázat) —
-- žádná citlivá data v tom nejsou, jen názvy skupin a přiřazení místností.
drop policy if exists "room_groups_select" on public.room_groups;
create policy "room_groups_select" on public.room_groups
  for select using (true);

drop policy if exists "room_group_rooms_select" on public.room_group_rooms;
create policy "room_group_rooms_select" on public.room_group_rooms
  for select using (true);

drop policy if exists "room_groups_admin_all" on public.room_groups;
create policy "room_groups_admin_all" on public.room_groups
  for all using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

drop policy if exists "room_group_rooms_admin_all" on public.room_group_rooms;
create policy "room_group_rooms_admin_all" on public.room_group_rooms
  for all using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- Náhled popisků je veřejný, i bez přihlášení (jsou i na veřejném Půdorysu).
drop policy if exists "floorplan_labels_select" on public.floorplan_labels;
create policy "floorplan_labels_select" on public.floorplan_labels
  for select using (true);

drop policy if exists "floorplan_labels_admin_all" on public.floorplan_labels;
create policy "floorplan_labels_admin_all" on public.floorplan_labels
  for all using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- ---------- Pravidla rezervací, která dřív hlídala jen obrazovka ----------
-- Platí pro každý zápis, i kdyby někdo appku obešel. Admin smí rezervovat
-- zpětně a mimo skupiny místností; trvale obsazené místo nejde ani jemu.
create or replace function public.check_booking_rules()
returns trigger as $$
declare
  my_role user_role := public.current_role();
  my_group uuid;
  moved_room boolean := tg_op = 'INSERT' or new.room_id is distinct from old.room_id;
  moved_start boolean := tg_op = 'INSERT' or new.starts_at is distinct from old.starts_at;
  moved_end boolean := tg_op = 'INSERT' or new.ends_at is distinct from old.ends_at;
begin
  if (moved_start or moved_end) and new.ends_at - new.starts_at > interval '24 hours' then
    raise exception 'Rezervace může trvat nejvýš 24 hodin.';
  end if;

  if moved_room and exists (
    select 1 from public.rooms r
    where r.id = new.room_id and nullif(trim(r.permanent_occupant), '') is not null
  ) then
    raise exception 'Tohle místo je trvale obsazené a nejde rezervovat.';
  end if;

  -- Bez přihlášeného uživatele jde o správu přímo v Supabase.
  if auth.uid() is null or my_role = 'admin' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.ends_at <= now() and (moved_room or moved_start or moved_end) then
    raise exception 'Proběhlou rezervaci už nejde měnit.';
  end if;

  -- 15 minut rezerva: schůzka, která právě začala.
  if (moved_start and new.starts_at < now() - interval '15 minutes')
     or (moved_end and new.ends_at <= now()) then
    raise exception 'Do minulosti rezervovat nejde.';
  end if;

  if moved_room then
    select room_group_id into my_group from public.profiles where id = auth.uid();
    if my_group is not null and not exists (
      select 1 from public.room_group_rooms g
      where g.group_id = my_group and g.room_id = new.room_id
    ) then
      raise exception 'Tuhle místnost váš účet nemůže rezervovat.';
    end if;
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists bookings_check_rules on public.bookings;
create trigger bookings_check_rules
  before insert or update on public.bookings
  for each row execute function public.check_booking_rules();

-- ---------- Obsazenost pro kalendář ----------
-- Kdokoli vidí, kdy je místnost obsazená. Kdo a proč, vidí jen lidé s právem
-- rezervovat a admin; účet "jen náhled" si může založit každý, proto ho
-- bereme jako veřejnost. Vlastní rezervaci vidí každý celou.
create or replace function public.get_bookings(range_start timestamptz, range_end timestamptz default null)
returns table (
  id uuid,
  room_id uuid,
  user_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  purpose text,
  recurrence_group_id uuid,
  who text
) as $$
  select
    b.id,
    b.room_id,
    case when v.can_manage then b.user_id end,
    b.starts_at,
    b.ends_at,
    case when v.can_read then b.purpose end,
    case when v.can_manage then b.recurrence_group_id end,
    case when v.can_read then coalesce(nullif(trim(p.full_name), ''), split_part(p.email, '@', 1)) end
  from public.bookings b
  join public.profiles p on p.id = b.user_id
  cross join (select auth.uid() as uid, public.current_role() as role) me
  cross join lateral (
    select
      coalesce(b.user_id = me.uid or me.role = 'admin', false) as can_manage,
      coalesce(b.user_id = me.uid or me.role in ('booker', 'admin'), false) as can_read
  ) v
  where b.ends_at > range_start
    and (range_end is null or b.starts_at < range_end)
  order by b.starts_at, b.id;
$$ language sql stable security definer set search_path = public;

revoke execute on function public.get_bookings(timestamptz, timestamptz) from public;
grant execute on function public.get_bookings(timestamptz, timestamptz) to anon, authenticated;

-- ---------- Funkce pro adminy: změna role uživatele ----------
-- Volá se z appky (Admin sekce), sama si ověří, že volající je admin.
create or replace function public.admin_set_role(target_user_id uuid, new_role user_role)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit role.';
  end if;
  update public.profiles set role = new_role where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

revoke execute on function public.admin_set_role(uuid, user_role) from public, anon;
grant execute on function public.admin_set_role(uuid, user_role) to authenticated;

-- Nastavení měsíčního limitu hodin (jen evidenční, appka kvůli němu
-- nikdy nic neblokuje) — volá se ze Správy, sama ověří, že volající je admin.
create or replace function public.admin_set_hours_limit(target_user_id uuid, new_limit numeric)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit limit hodin.';
  end if;
  update public.profiles set monthly_hours_limit = new_limit where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

revoke execute on function public.admin_set_hours_limit(uuid, numeric) from public, anon;
grant execute on function public.admin_set_hours_limit(uuid, numeric) to authenticated;

-- Nastavení skupiny místností uživateli — volá se ze Správy, sama ověří,
-- že volající je admin.
create or replace function public.admin_set_room_group(target_user_id uuid, new_group_id uuid)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit skupinu místností.';
  end if;
  update public.profiles set room_group_id = new_group_id where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

revoke execute on function public.admin_set_room_group(uuid, uuid) from public, anon;
grant execute on function public.admin_set_room_group(uuid, uuid) to authenticated;

-- ============================================================
-- Po spuštění tohoto souboru:
-- 1) Přihlaste se do appky svým e-mailem (vznikne vám profil s rolí 'viewer')
-- 2) V Supabase -> SQL Editor spusťte (s vaším e-mailem):
--    update public.profiles set role = 'admin' where email = 'vas@email.cz';
-- 3) Od teď si další role přidělujete přímo v appce v sekci /admin
-- ============================================================
