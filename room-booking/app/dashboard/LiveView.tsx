"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import LivePlan from "./LivePlan";
import type { PlanStatus } from "./plan-shared";
import {
  MAX_OFFERED,
  SMALL_MAX,
  byCapacity,
  byOffer,
  findSlots,
  fitsSize,
  isHall,
  isLocked,
  knownCapacity,
  plural,
  roomState,
  skipHall,
  type RoomState,
  type Size,
} from "@/lib/availability";
import { addDaysLocalStr, fmtDay, fmtTime, localToIso, toLocalDateStr, toLocalTimeStr } from "@/lib/date";
import { floorLabel } from "@/lib/floors";
import type { Booking, FloorplanLabel, Room } from "@/lib/types";

type Mode = "now" | "pick" | "find";

const MIN = 60_000;
const DAY_START = 7;
const DAY_END = 21;
const STEP = 15;
// Kratší okno, než tohle, už nemá smysl nabízet.
const SHORTEST = 15 * MIN;

const SIZES: { value: Size; label: string }[] = [
  { value: "solo", label: "Sám" },
  { value: "small", label: `Do ${SMALL_MAX} lidí` },
  { value: "big", label: "Víc lidí" },
];
const DURATIONS = [30, 90, 180, 240, 480];
const durationLabel = (m: number) =>
  m < 60 ? `${m} minut` : `${String(m / 60).replace(".", ",")} ${m === 90 ? "hodiny" : plural(m / 60, "hodina", "hodiny", "hodin")}`;

const toTime = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
const iso = (ms: number) => new Date(ms).toISOString();
const time = (ms: number) => fmtTime(iso(ms));
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function dayName(date: string, today: string) {
  if (date === today) return "Dnes";
  if (date === addDaysLocalStr(today, 1)) return "Zítra";
  return fmtDay(localToIso(date, "12:00"));
}

export default function LiveView({
  rooms,
  labels,
  bookings,
  initialNow,
  currentUserId,
  canBook,
  onQuickBook,
  onOpenRoom,
}: {
  rooms: Room[];
  labels: FloorplanLabel[];
  bookings: Booking[];
  // Čas ze serveru, ať první vykreslení v prohlížeči vyjde stejně.
  initialNow: number;
  currentUserId: string | null;
  canBook: boolean;
  // Vrací text chyby, nebo null, když se rezervace povedla.
  onQuickBook: (room: Room, start: number, end: number) => Promise<string | null>;
  // Podrobný panel (účel, opakování, seznam rezervací) s předvyplněným časem.
  onOpenRoom: (room: Room, date: string, start: string, end: string) => void;
}) {
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const today = toLocalDateStr(new Date(now));
  const nowMin = toMinutes(toLocalTimeStr(new Date(now)));

  // Večer už nikdo nehledá místnost "teď", appka rovnou ukáže zítřek ráno.
  const [mode, setMode] = useState<Mode>(() => (nowMin >= 20 * 60 ? "pick" : "now"));
  const [date, setDate] = useState(() => (nowMin >= 20 * 60 ? addDaysLocalStr(today, 1) : today));
  const [minute, setMinute] = useState(() =>
    nowMin >= 20 * 60 ? 9 * 60 : Math.max(8 * 60, Math.ceil(nowMin / STEP) * STEP)
  );
  const [size, setSize] = useState<Size>("small");
  const [duration, setDuration] = useState(60);

  const earliest = date === today ? Math.ceil(nowMin / STEP) * STEP : DAY_START * 60;
  const latest = DAY_END * 60 - STEP;
  const pickMinute = Math.min(latest, Math.max(minute, earliest));

  // "Teď" se zaokrouhluje dolů na 5 minut, ať čas v tlačítku neskáče.
  const viewDate = mode === "pick" ? date : today;
  const start =
    mode === "pick"
      ? Date.parse(localToIso(date, toTime(pickMinute)))
      : Math.floor(now / (5 * MIN)) * 5 * MIN;
  const midnight = Date.parse(localToIso(viewDate, "23:59"));
  const end = Math.min(start + duration * MIN, midnight);

  const states = useMemo(
    () => new Map(rooms.map((r) => [r.id, roomState(r.id, bookings, start, end)])),
    [rooms, bookings, start, end]
  );

  function myBooking(room: Room) {
    if (!currentUserId) return undefined;
    return bookings.find(
      (b) =>
        b.room_id === room.id &&
        b.user_id === currentUserId &&
        Date.parse(b.starts_at) < end &&
        Date.parse(b.ends_at) > start
    );
  }

  function statusOf(room: Room): PlanStatus {
    if (isLocked(room)) return "locked";
    if (myBooking(room)) return "mine";
    return states.get(room.id)?.kind ?? "busy";
  }

  const usable = rooms.filter((r) => !isLocked(r));
  const desks = usable.filter((r) => r.type === "space").sort(byCapacity);
  const rank: Record<PlanStatus, number> = { mine: 0, free: 1, short: 2, busy: 3, locked: 4 };
  const fitting = usable
    .filter((r) => r.type === "meeting_room" && fitsSize(r, size))
    .sort((a, b) => rank[statusOf(a)] - rank[statusOf(b)] || byOffer(a, b));

  const freeDesks = desks.filter((r) => statusOf(r) === "free");
  const cowork = size === "solo" ? freeDesks : [];
  const freeRooms = skipHall(
    [...fitting.filter((r) => statusOf(r) === "free"), ...cowork],
    size
  ).filter((r) => r.type === "meeting_room");
  // Bez volné místnosti dostane člověk, který hledá jen pro sebe, cowork.
  const deskFirst = size === "solo" && freeRooms.length === 0;
  const n = deskFirst ? freeDesks.length : freeRooms.length;

  const usableNow = (r: Room) => {
    const s = states.get(r.id);
    return s?.kind === "free" || (s?.kind === "short" && s.until - start >= SHORTEST);
  };
  const otherUsable = cowork.length > 0 || fitting.some((r) => !isHall(r) && usableNow(r));
  // Sál se pro pár lidí ukáže, jen když nic jiného volného nezbývá.
  const hallHidden = (r: Room) =>
    size !== "big" &&
    isHall(r) &&
    statusOf(r) !== "mine" &&
    (statusOf(r) === "free" ? !freeRooms.includes(r) : otherUsable);
  const pool = fitting.filter((r) => !hallHidden(r));
  const offered =
    size === "big"
      ? pool
      : pool.filter((r) => statusOf(r) === "mine" || usableNow(r)).slice(0, MAX_OFFERED);
  const hidden = pool.filter((r) => !offered.includes(r));
  const hiddenFree = hidden.filter((r) => statusOf(r) === "free").length;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [size]);
  const listed = expanded ? [...offered, ...hidden] : offered;
  const deskCard = size === "solo" && desks.length > 0;
  const foldedDesks = deskCard && !deskFirst;
  const moreText = [
    foldedDesks ? `cowork (${freeDesks.length} ${plural(freeDesks.length, "volné místo", "volná místa", "volných míst")})` : null,
    hidden.length
      ? hiddenFree === hidden.length
        ? `${hiddenFree} ${plural(hiddenFree, "volná místnost", "volné místnosti", "volných místností")}`
        : `${hidden.length} ${plural(hidden.length, "místnost", "místnosti", "místností")}${
            hiddenFree ? ` (${hiddenFree} ${plural(hiddenFree, "volná", "volné", "volných")})` : ""
          }`
      : null,
  ]
    .filter(Boolean)
    .join(" a ");

  // Půdorys: patro vybírá člověk, nebo karta, na kterou zrovna ukazuje.
  const [floor, setFloor] = useState<number>(
    () => (offered[0] ?? desks[0] ?? rooms.find((r) => r.floor !== null))?.floor ?? 0
  );
  const [focusId, setFocusId] = useState<string | null>(null);
  const hoverTimer = useRef<number>(undefined);
  function pointAt(room: Room | null) {
    window.clearTimeout(hoverTimer.current);
    setFocusId(room?.id ?? null);
    if (room && room.floor !== null) {
      const next = room.floor;
      hoverTimer.current = window.setTimeout(() => setFloor(next), 140);
    }
  }
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  // Po změně výběru ukázat patro s první vyhovující místností.
  const topFloor = (deskFirst ? (freeDesks[0] ?? offered[0]) : offered[0])?.floor;
  useEffect(() => {
    if (topFloor !== null && topFloor !== undefined) setFloor(topFloor);
  }, [size, topFloor]);

  // Karty se po změně pořadí plynule přesunou na nové místo.
  const cards = useRef(new Map<string, HTMLElement>());
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const order = [size, mode === "find", ...listed.map((r) => r.id)].join();
  useLayoutEffect(() => {
    const before = positions.current;
    const after = new Map<string, { x: number; y: number }>();
    cards.current.forEach((el, id) => {
      const next = { x: el.offsetLeft, y: el.offsetTop };
      after.set(id, next);
      const prev = before.get(id);
      if (!prev || (prev.x === next.x && prev.y === next.y) || reducedMotion()) return;
      el.animate(
        [
          { transform: `translate(${prev.x - next.x}px, ${prev.y - next.y}px)` },
          { transform: "none" },
        ],
        { duration: 460, easing: "cubic-bezier(.2,1.15,.4,1)" }
      );
    });
    positions.current = after;
  }, [order]);

  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ roomId: string; text: string } | null>(null);
  useEffect(() => setError(null), [mode, date, minute, size, duration]);

  async function book(room: Room, until: number) {
    if (pending) return;
    if (!canBook) {
      onOpenRoom(room, viewDate, time(start), time(until));
      return;
    }
    setPending(room.id);
    setError(null);
    const text = await onQuickBook(room, start, until);
    if (text) setError({ roomId: room.id, text });
    setPending(null);
  }

  const slots = useMemo(
    () =>
      mode === "find"
        ? findSlots(
            rooms,
            bookings,
            now,
            duration,
            size
          )
        : [],
    [mode, rooms, bookings, now, duration, size]
  );
  const slotDays = [...new Set(slots.map((s) => s.date))];

  const pct = (ms: number) => {
    const open = Date.parse(localToIso(viewDate, toTime(DAY_START * 60)));
    return Math.min(100, Math.max(0, ((ms - open) / ((DAY_END - DAY_START) * 60 * MIN)) * 100));
  };

  function stateText(room: Room, state: RoomState) {
    const mine = myBooking(room);
    if (mine) return `Vaše rezervace ${fmtTime(mine.starts_at)}–${fmtTime(mine.ends_at)}`;
    if (state.kind === "busy")
      return toLocalDateStr(new Date(state.from)) === viewDate
        ? `Obsazeno, volné od ${time(state.from)}`
        : "Obsazeno celý den";
    if (state.kind === "short") return `Volné jen do ${time(state.until)}`;
    return state.until ? `Volné do ${time(state.until)}` : "Volné do konce dne";
  }

  function dayStrip(room: Room) {
    const from = Date.parse(localToIso(viewDate, toTime(DAY_START * 60)));
    const to = Date.parse(localToIso(viewDate, toTime(DAY_END * 60)));
    const busy = bookings.filter(
      (b) => b.room_id === room.id && Date.parse(b.starts_at) < to && Date.parse(b.ends_at) > from
    );
    return (
      <div className="lv-day" aria-hidden="true">
        {busy.map((b) => {
          const left = pct(Date.parse(b.starts_at));
          return (
            <i
              key={b.id}
              className={currentUserId && b.user_id === currentUserId ? "mine" : ""}
              style={{ left: `${left}%`, width: `${Math.max(1, pct(Date.parse(b.ends_at)) - left)}%` }}
              title={`${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)} ${b.who ?? "Obsazeno"}`}
            />
          );
        })}
        <b style={{ left: `${pct(start)}%`, width: `${Math.max(1, pct(end) - pct(start))}%` }} />
      </div>
    );
  }

  // Hlavní akce je jen jedna: první místnost, kterou jde vzít na celou dobu.
  const primaryId = offered.find((r) => statusOf(r) === "free")?.id;

  function card(room: Room) {
    const state = states.get(room.id) as RoomState;
    const status = statusOf(room);
    const until = state.kind === "short" ? state.until : end;
    const bookable = status === "free" || (status === "short" && until - start >= SHORTEST);
    const cap = knownCapacity(room);
    return (
      <article
        key={room.id}
        id={`room-${room.id}`}
        ref={(el) => {
          if (el) cards.current.set(room.id, el);
          else cards.current.delete(room.id);
        }}
        className={`lv-card ${status} ${focusId === room.id ? "focus" : ""}`}
        onMouseEnter={() => pointAt(room)}
        onMouseLeave={() => pointAt(null)}
        onFocus={() => pointAt(room)}
        onBlur={() => pointAt(null)}
      >
        <div className="lv-card-head">
          <h3>{room.name}</h3>
          <span>
            {[room.floor === null ? null : floorLabel(room.floor), cap ? `až ${cap} lidí` : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <p className="lv-state">{stateText(room, state)}</p>
        {dayStrip(room)}
        <div className="lv-card-actions">
          {bookable && (
            <button
              type="button"
              className={`lv-btn book ${room.id === primaryId ? "red" : ""}`}
              disabled={pending !== null}
              onClick={() => book(room, until)}
            >
              {pending === room.id ? "Rezervuji…" : `Rezervovat ${time(start)}–${time(until)}`}
            </button>
          )}
          <button
            type="button"
            className="lv-btn quiet"
            onClick={() => onOpenRoom(room, viewDate, time(start), time(until))}
          >
            Podrobnosti
          </button>
        </div>
        {error?.roomId === room.id && (
          <p className="lv-error" role="alert">
            {error.text}
          </p>
        )}
      </article>
    );
  }

  function deskGrid() {
    return (
      <article className={`lv-card lv-desks ${freeDesks.length ? "free" : "busy"}`}>
        <div className="lv-card-head">
          <h3>Cowork</h3>
          <span>
            {freeDesks.length} z {desks.length} volných
          </span>
        </div>
        <div className="lv-desk-grid">
          {desks.map((r) => {
            const s = statusOf(r);
            return (
              <button
                key={r.id}
                type="button"
                className={`${s} ${focusId === r.id ? "focus" : ""}`}
                disabled={pending !== null}
                title={r.name}
                onMouseEnter={() => pointAt(r)}
                onMouseLeave={() => pointAt(null)}
                onClick={() => (s === "free" ? book(r, end) : onOpenRoom(r, viewDate, time(start), time(end)))}
              >
                <strong>{r.name.replace(/^cowork\s*/i, "") || r.name}</strong>
                <span>{stateText(r, states.get(r.id) as RoomState)}</span>
              </button>
            );
          })}
        </div>
        {error && desks.some((r) => r.id === error.roomId) && (
          <p className="lv-error" role="alert">
            {error.text}
          </p>
        )}
      </article>
    );
  }

  const noun =
    deskFirst
      ? plural(n, "místo v coworku", "místa v coworku", "míst v coworku")
      : plural(n, "místnost", "místnosti", "místností");
  const verb = plural(n, "je", "jsou", "je");
  const adjective =
    deskFirst ? plural(n, "volné", "volná", "volných") : plural(n, "volná", "volné", "volných");
  const when =
    mode === "now" ? "Teď" : `${dayName(date, today)} ${date === today || date === addDaysLocalStr(today, 1) ? "v " : ""}${toTime(pickMinute)}`;
  // Pozdě večer už dnes není co vybírat, nabídka začíná zítřkem.
  const firstDay = nowMin > latest ? addDaysLocalStr(today, 1) : today;
  const dayChips = Array.from({ length: 5 }, (_, i) => addDaysLocalStr(firstDay, i));

  return (
    <div className="lv">
      <div className="lv-hero">
        <h2 aria-live="polite">
          {mode === "find" ? (
            <>Nejbližší volné termíny</>
          ) : n === 0 ? (
            <>
              {when} nic není volné na celou dobu
            </>
          ) : (
            <>
              {when} {verb}{" "}
              <span className="lv-n" key={`${n}-${size}`}>
                {n}
              </span>{" "}
              {adjective} {noun}
            </>
          )}
        </h2>

        <div className="lv-controls">
          <div className="lv-seg" role="group" aria-label="Kdy">
            {(
              [
                ["now", "Teď"],
                ["pick", "Vybrat čas"],
                ["find", "Najít termín"],
              ] as [Mode, string][]
            ).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>
                {label}
              </button>
            ))}
          </div>
          <div className="lv-seg" role="group" aria-label="Kolik lidí">
            {SIZES.map((s) => (
              <button key={s.value} type="button" aria-pressed={size === s.value} onClick={() => setSize(s.value)}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="lv-seg" role="group" aria-label="Jak dlouho">
            {[60, 120].map((m) => (
              <button key={m} type="button" aria-pressed={duration === m} onClick={() => setDuration(m)}>
                {durationLabel(m)}
              </button>
            ))}
            <select
              aria-label="Jiná délka"
              className={DURATIONS.includes(duration) ? "on" : ""}
              value={DURATIONS.includes(duration) ? duration : ""}
              onChange={(e) => e.target.value && setDuration(Number(e.target.value))}
            >
              <option value="">Jinak</option>
              {DURATIONS.map((m) => (
                <option key={m} value={m}>
                  {durationLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {mode === "pick" && (
          <div className="lv-when">
            <div className="lv-days">
              {dayChips.map((d) => (
                <button key={d} type="button" aria-pressed={date === d} onClick={() => setDate(d)}>
                  {dayName(d, today)}
                </button>
              ))}
              <input
                type="date"
                aria-label="Jiný den"
                min={firstDay}
                value={date}
                onChange={(e) => {
                  if (e.target.value >= firstDay) setDate(e.target.value);
                }}
              />
            </div>
            <div className="lv-slider">
              <output style={{ left: `${((pickMinute / 60 - DAY_START) / (latest / 60 - DAY_START)) * 100}%` }}>
                {toTime(pickMinute)}
              </output>
              <input
                type="range"
                min={DAY_START * 60}
                max={latest}
                step={STEP}
                value={pickMinute}
                aria-label="Začátek"
                aria-valuetext={toTime(pickMinute)}
                onChange={(e) => setMinute(Number(e.target.value))}
              />
              <div className="lv-ticks" aria-hidden="true">
                {[7, 9, 11, 13, 15, 17, 19].map((h) => (
                  <span key={h} style={{ left: `${((h - DAY_START) / (latest / 60 - DAY_START)) * 100}%` }}>
                    {h}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="lv-body">
        <div className="lv-list">
          {mode === "find" ? (
            <>
              {slotDays.map((d) => (
                <section key={d} className="lv-slots">
                  <h3>{dayName(d, today)}</h3>
                  {slots
                    .filter((s) => s.date === d)
                    .map((s) => (
                      <button
                        key={s.start}
                        type="button"
                        onMouseEnter={() => pointAt(s.bestRoom)}
                        onMouseLeave={() => pointAt(null)}
                        onClick={() => {
                          setDate(s.date);
                          setMinute(toMinutes(time(s.start)));
                          setMode("pick");
                        }}
                      >
                        <strong>
                          {time(s.start)}–{time(s.start + duration * MIN)}
                        </strong>
                        <span>
                          {s.bestRoom.name}
                          {s.rooms > 1 ? ` a ${s.rooms - 1} ${plural(s.rooms - 1, "další", "další", "dalších")}` : ""}
                        </span>
                      </button>
                    ))}
                </section>
              ))}
              <p className="lv-note">
                {slots.length === 0
                  ? "V příštích týdnech se nic takového nenašlo. Zkuste kratší dobu."
                  : "Hledá se v pracovní dny od 8 do 18 hodin."}
              </p>
            </>
          ) : (
            <>
              {deskCard && deskFirst && deskGrid()}
              {listed.map(card)}
              {expanded && foldedDesks && deskGrid()}
              {moreText && (
                <button
                  type="button"
                  className="lv-more"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? "Skrýt další možnosti" : `Další možnosti: ${moreText}`}
                </button>
              )}
              {n === 0 && (
                <button type="button" className="lv-btn dark wide" onClick={() => setMode("find")}>
                  Najít nejbližší volný termín
                </button>
              )}
              {rooms.length === 0 && (
                <p className="lv-note">
                  Váš účet zatím nemá přiřazené žádné místnosti. Ozvěte se prosím správci.
                </p>
              )}
              {rooms.length > 0 && fitting.length === 0 && size !== "solo" && (
                <p className="lv-note">Pro tolik lidí tu žádná místnost není.</p>
              )}
            </>
          )}
        </div>

        <LivePlan
          rooms={rooms}
          labels={labels}
          floor={floor}
          at={start}
          onFloor={setFloor}
          statusOf={statusOf}
          dimmed={(r) => !isLocked(r) && (!fitsSize(r, size) || hallHidden(r))}
          describe={(r) =>
            isLocked(r) ? "Trvale obsazeno" : stateText(r, states.get(r.id) as RoomState)
          }
          focusId={focusId}
          onFocus={setFocusId}
          onPick={(room) => {
            const el = cards.current.get(room.id);
            if (el && mode !== "find") {
              el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
              setFocusId(room.id);
            } else {
              onOpenRoom(room, viewDate, time(start), time(end));
            }
          }}
        />
      </div>
    </div>
  );
}
