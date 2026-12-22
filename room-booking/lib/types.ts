export type UserRole = "viewer" | "booker" | "admin";
export type RoomType = "meeting_room" | "space";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  monthly_hours_limit: number | null;
  // NULL = vidí všechny místnosti/prostory (výchozí). Nastavená skupina =
  // appka mu ukáže jen místnosti přiřazené do téhle skupiny (např. "Fixní
  // místo" = jen zasedačky + Velký sál, bez ostatního coworku).
  room_group_id: string | null;
  created_at: string;
}

export interface RoomGroup {
  id: string;
  name: string;
  created_at: string;
}

export interface FloorplanLabel {
  id: string;
  text: string;
  pos_x: number;
  pos_y: number;
  // Které patro (viz lib/floors.ts) — NULL = nezařazeno, na žádném
  // konkrétním půdorysu se nezobrazí.
  floor: number | null;
  created_at: string;
}

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  description: string | null;
  capacity: number | null;
  pos_x: number;
  pos_y: number;
  // Šířka/výška místnosti na půdorysu, v % šířky/výšky obrázku — NULL u
  // obou = appka ukáže starou malou "kartičku" na jednom bodě (výchozí
  // stav, dokud admin místnost na Půdorysu neroztáhne do reálné velikosti).
  pos_w: number | null;
  pos_h: number | null;
  // Otočit popisek (kód/název) o 90° — hodí se pro úzké/vysoké místnosti,
  // kde se text "naležato" lépe vejde a líp se čte.
  label_rotated: boolean;
  // Které patro (viz lib/floors.ts) — NULL = nezařazeno (appka místnost
  // ukáže v seznamech, ale na žádném půdorysu, dokud admin patro nenastaví).
  floor: number | null;
  // Trvale obsazeno (jméno/firma) — když je vyplněné, appka místnost
  // ukáže jako obsazenou a nejde přes ni založit novou rezervaci (admin
  // pole zase vyprázdní, až se místo uvolní). NULL/prázdné = normálně
  // volné k rezervaci jako dřív.
  permanent_occupant: string | null;
  created_at: string;
}

export interface Booking {
  id: string;
  room_id: string;
  // NULL = cizí rezervace, kterou dotyčný nemůže spravovat.
  user_id: string | null;
  starts_at: string;
  ends_at: string;
  purpose: string | null;
  // Sdílené appkou vygenerované UUID pro všechny termíny jedné opakované
  // rezervace (týdně/měsíčně) — NULL u jednorázové rezervace.
  recurrence_group_id: string | null;
  // Jen ve Správě (čte se tam přímo tabulka).
  created_at?: string;
  profiles?: { email: string; full_name: string | null } | null;
  // Kdo rezervoval — z funkce get_bookings, NULL = dotyčný to nemá vidět.
  who?: string | null;
}
