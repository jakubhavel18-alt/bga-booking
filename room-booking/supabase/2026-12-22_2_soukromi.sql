-- ============================================================
-- KROK 2 ze 2: spusťte AŽ PO nasazení nové verze appky na Vercel.
-- Stará verze by po něm ukazovala kalendář prázdný.
--
-- Skryje e-maily, jména a účel rezervací před veřejností.
-- ============================================================

begin;

-- Profily (e-maily, role, limity): každý jen svůj, admin všechny.
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    auth.uid() = id or public.current_role() = 'admin'
  );

-- Rezervace přímo z tabulky: vlastní, admin všechny. Obsazenost pro
-- ostatní vrací funkce get_bookings bez jmen a účelu.
drop policy if exists "bookings_select" on public.bookings;
create policy "bookings_select" on public.bookings
  for select using (
    auth.uid() = user_id or public.current_role() = 'admin'
  );

commit;
