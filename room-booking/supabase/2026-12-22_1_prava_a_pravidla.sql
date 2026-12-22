-- ============================================================
-- KROK 1 ze 2: spusťte HNED, ještě před nasazením nové verze appky.
-- Funguje i se starou verzí. Jde bezpečně spustit opakovaně.
--
-- Opravuje kritickou chybu: funkce pro správu šlo zavolat bez přihlášení.
-- Role pak vyšla NULL a kontrola "<> 'admin'" volání pustila dál.
-- ============================================================

begin;

create or replace function public.admin_set_role(target_user_id uuid, new_role user_role)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit role.';
  end if;
  update public.profiles set role = new_role where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function public.admin_set_hours_limit(target_user_id uuid, new_limit numeric)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit limit hodin.';
  end if;
  update public.profiles set monthly_hours_limit = new_limit where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

create or replace function public.admin_set_room_group(target_user_id uuid, new_group_id uuid)
returns void as $$
begin
  if public.current_role() is distinct from 'admin' then
    raise exception 'Pouze admin může měnit skupinu místností.';
  end if;
  update public.profiles set room_group_id = new_group_id where id = target_user_id;
end;
$$ language plpgsql security definer set search_path = public;

revoke execute on function public.admin_set_role(uuid, user_role) from public, anon;
revoke execute on function public.admin_set_hours_limit(uuid, numeric) from public, anon;
revoke execute on function public.admin_set_room_group(uuid, uuid) from public, anon;
grant execute on function public.admin_set_role(uuid, user_role) to authenticated;
grant execute on function public.admin_set_hours_limit(uuid, numeric) to authenticated;
grant execute on function public.admin_set_room_group(uuid, uuid) to authenticated;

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

commit;
