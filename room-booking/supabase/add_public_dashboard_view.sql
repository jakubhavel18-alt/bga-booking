-- ============================================================
-- Veřejný náhled bez přihlášení: kdokoli s odkazem na appku uvidí Půdorys
-- a Denní přehled (jen obsazenost), i bez účtu. Vytvořit,
-- zrušit nebo spravovat rezervaci pořád jde jen po přihlášení — appka
-- to sama hlídá v UI a databáze to navíc vynucuje ostatními politikami
-- níž (ty se touhle migrací nemění).
--
-- Spusťte v Supabase -> SQL Editor, jednou, na existujícím projektu.
-- ============================================================

-- Místnosti: číst může kdokoli, i bez přihlášení.
drop policy if exists "rooms_select" on public.rooms;
create policy "rooms_select" on public.rooms
  for select using (true);

-- Čtení rezervací a profilů tu dřív bylo taky veřejné. Od 22. 12. 2026 ho
-- řeší 2026-12-22_1_prava_a_pravidla.sql a 2026-12-22_2_soukromi.sql:
-- veřejnost vidí obsazenost, ale ne jména, e-maily a účel.
