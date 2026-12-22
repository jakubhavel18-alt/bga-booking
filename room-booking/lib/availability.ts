import { addDaysLocalStr, localToIso, toLocalDateStr } from "@/lib/date";
import type { Booking, Room } from "@/lib/types";

// Výpočty pro hlavní obrazovku: co je kdy volné a pro kolik lidí.
// Všechny časy jsou okamžiky v milisekundách, dny řetězce YYYY-MM-DD.

export type Size = "solo" | "small" | "big";

export const SMALL_MAX = 5;
const MIN = 60_000;

// Výchozí kapacita v databázi je 1. U zasedačky to znamená "nevyplněno".
export function knownCapacity(room: Room): number | null {
  return room.capacity && room.capacity > 1 ? room.capacity : null;
}

export function fitsSize(room: Room, size: Size): boolean {
  if (room.type === "space") return size === "solo";
  const cap = knownCapacity(room);
  return size !== "big" || cap === null || cap > SMALL_MAX;
}

// Pro jednoho a do pěti lidí se nabízejí nejvýš dvě místnosti, tyhle první.
export const MAX_OFFERED = 2;
const PREFERRED = ["zasedačka nahoře malá", "zasedačka nahoře velká"];
// Od téhle kapacity je to sál a pro pár lidí se nabízí až jako poslední.
const HALL_MIN = 20;
export const isHall = (room: Room) => (knownCapacity(room) ?? 0) >= HALL_MIN;

export function byOffer(a: Room, b: Room): number {
  const order = (r: Room) => {
    const i = PREFERRED.indexOf(r.name.trim().toLocaleLowerCase("cs"));
    return isHall(r) ? 99 : i < 0 ? PREFERRED.length : i;
  };
  return order(a) - order(b) || byCapacity(a, b);
}

// Vynechá sál, když je pro pár lidí volné i něco jiného.
export function skipHall(free: Room[], size: Size): Room[] {
  const rest = size === "big" ? free : free.filter((r) => !isHall(r));
  return rest.length > 0 ? rest : free;
}

export const isLocked = (room: Room) => !!room.permanent_occupant?.trim();

export type RoomState =
  // Volné celou požadovanou dobu; until = začátek další rezervace ten den.
  | { kind: "free"; until: number | null }
  // Teď volné, ale jen do začátku další rezervace.
  | { kind: "short"; until: number }
  // Obsazené; from = kdy se uvolní.
  | { kind: "busy"; from: number };

export function roomState(
  roomId: string,
  bookings: Booking[],
  start: number,
  end: number
): RoomState {
  const day = toLocalDateStr(new Date(start));
  const list = bookings
    .filter((b) => b.room_id === roomId)
    .map((b) => ({ s: Date.parse(b.starts_at), e: Date.parse(b.ends_at) }))
    .filter((b) => b.e > start)
    .sort((a, b) => a.s - b.s);

  // Navazující rezervace se berou jako jedna, ať "volné od" opravdu platí.
  let from = start;
  for (const b of list) if (b.s <= from && b.e > from) from = b.e;
  if (from > start) return { kind: "busy", from };

  const next = list.find((b) => b.s > start);
  if (next && next.s < end) return { kind: "short", until: next.s };
  return { kind: "free", until: next && toLocalDateStr(new Date(next.s)) === day ? next.s : null };
}

export interface FoundSlot {
  date: string;
  start: number;
  rooms: number;
  bestRoom: Room;
}

// Státní svátky s pevným datem (MM-DD). Velikonoce se posouvají, ty tu nejsou.
const HOLIDAYS = new Set([
  "01-01", "05-01", "05-08", "07-05", "07-06", "09-28", "10-28", "11-17", "12-24", "12-25", "12-26",
]);

// Nejbližší volné termíny v pracovní dny 8–18 h, nejvýš tři na den.
export function findSlots(
  rooms: Room[],
  bookings: Booking[],
  now: number,
  durationMin: number,
  size: Size,
  maxDays = 5
): FoundSlot[] {
  const found: FoundSlot[] = [];
  const candidates = rooms.filter((r) => !isLocked(r) && fitsSize(r, size)).sort(byOffer);
  let date = toLocalDateStr(new Date(now));
  let days = 0;
  for (let i = 0; i < 30 && days < maxDays; i++, date = addDaysLocalStr(date, 1)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6 || HOLIDAYS.has(date.slice(5))) continue;
    const open = Date.parse(localToIso(date, "08:00"));
    const close = Date.parse(localToIso(date, "18:00"));
    let perDay = 0;
    let t = open;
    while (t + durationMin * MIN <= close && perDay < 3) {
      const free =
        t < now
          ? []
          : skipHall(
              candidates.filter(
                (r) => roomState(r.id, bookings, t, t + durationMin * MIN).kind === "free"
              ),
              size
            );
      if (free.length > 0) {
        found.push({ date, start: t, rooms: free.length, bestRoom: free[0] });
        perDay++;
        t += Math.max(durationMin, 60) * MIN;
      } else {
        t += 30 * MIN;
      }
    }
    if (perDay > 0) days++;
  }
  return found;
}

// Nejmenší dostatečná místnost první, nevyplněná kapacita až na konec.
export function byCapacity(a: Room, b: Room): number {
  return (
    (knownCapacity(a) ?? 999) - (knownCapacity(b) ?? 999) || a.name.localeCompare(b.name, "cs")
  );
}

// České tvary: 1 místnost, 2 místnosti, 5 místností.
export function plural(n: number, one: string, few: string, many: string): string {
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many;
}
