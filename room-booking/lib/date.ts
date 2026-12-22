// Všechny časy v appce jsou čas budovy (Europe/Prague), ne čas zařízení.
// Server na Vercelu běží v UTC, takže bez toho ukazoval časy o hodinu (v létě
// o dvě) jinak než prohlížeč. Datum se předává jako řetězec YYYY-MM-DD a
// počítá se s ním čistě kalendářně, bez převodů mezi pásmy.

export const TIME_ZONE = "Europe/Prague";

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function zonedParts(d: Date) {
  const p = Object.fromEntries(partsFormat.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, second: p.second };
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toLocalDateStr(d: Date): string {
  return zonedParts(d).date;
}

export function toLocalTimeStr(d: Date): string {
  return zonedParts(d).time;
}

export function todayLocalStr(): string {
  return toLocalDateStr(new Date());
}

// "2026-12-22" + "14:00" v čase budovy -> okamžik v UTC (ISO). Posun se
// počítá dvakrát, ať sedí i v den změny letního času.
export function localToIso(dateStr: string, time: string): string {
  const wall = Date.parse(`${dateStr}T${time}:00Z`);
  const offsetAt = (ms: number) => {
    const p = zonedParts(new Date(ms));
    return Date.parse(`${p.date}T${p.time}:${p.second}Z`) - Math.floor(ms / 1000) * 1000;
  };
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess)).toISOString();
}

export function addDaysLocalStr(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

// Posun o celé měsíce. Když v cílovém měsíci den chybí (31. ledna + 1),
// vyjde poslední den měsíce, ne začátek dalšího.
export function addMonthsLocalStr(dateStr: string, delta: number): string {
  const [y, m, day] = dateStr.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + delta, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(day, lastDay))}`;
}

// Pondělí týdne, ve kterém leží dané datum (česká konvence Po–Ne).
export function startOfWeekLocalStr(dateStr: string): string {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0 = Ne
  return addDaysLocalStr(dateStr, day === 0 ? -6 : 1 - day);
}

export function fmtTime(iso: string): string {
  return toLocalTimeStr(new Date(iso));
}

export function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString("cs-CZ", {
    timeZone: TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "numeric",
  });
}
