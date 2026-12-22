"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Room, Booking } from "@/lib/types";
import {
  addDaysLocalStr,
  fmtDay,
  fmtTime,
  localToIso,
  startOfWeekLocalStr,
  toLocalDateStr,
  toLocalTimeStr,
  todayLocalStr,
} from "@/lib/date";
import { bookingErrorText, fetchBookings } from "@/lib/bookings";

const WINDOW_START = 7; // 07:00
const WINDOW_END = 21; // 21:00
// Výchozí délka nové rezervace založené klikem v přehledu.
const DEFAULT_DURATION_MIN = 60;
// Přetažením i klikem se čas zaokrouhluje na tohle — ať netrefíte
// "13:03" omylem místo "13:00".
const SNAP_MIN = 15;

type ViewMode = "day" | "week";

type DragState = {
  bookingId: string;
  startClientX: number;
  startClientY: number;
  origStartMs: number;
  durationMs: number;
  moved: boolean;
  previewStartMs: number;
  previewEndMs: number;
  // Přetahování mezi místnostmi — místnost, ve které rezervace vznikla,
  // a místnost, nad kterou je teď kurzor (zjištěno přes elementFromPoint).
  // rowOffsetPx jen vizuálně posune termín do řádku, nad kterým je kurzor,
  // aniž by se blok reálně přesouval v DOM (to by přerušilo pointer capture).
  origRoomId: string;
  currentRoomId: string;
  rowOffsetPx: number;
  // Kurzor je nad trvale obsazenou místností, tam rezervace nesmí.
  overLocked: boolean;
};

function roomCode(rooms: Room[], room: Room) {
  const idx = rooms.findIndex((r) => r.id === room.id);
  return `R-${String(idx + 1).padStart(2, "0")}`;
}

function fmtDayHeader(dateStr: string) {
  return fmtDay(localToIso(dateStr, "12:00"));
}

// Minuty od půlnoci daného dne v čase budovy (jiný den = před 0 / po 24:00).
function minutesInDay(iso: string, dayStr: string) {
  const d = new Date(iso);
  const day = toLocalDateStr(d);
  if (day < dayStr) return 0;
  if (day > dayStr) return 24 * 60;
  const [h, m] = toLocalTimeStr(d).split(":").map(Number);
  return h * 60 + m;
}

// Běžně 7–21 h. Když je v ten den rezervace dřív nebo později, osa se
// rozšíří, ať žádná nezůstane schovaná za okrajem.
function windowFor(bookings: Booking[], dayStr: string) {
  let start = WINDOW_START;
  let end = WINDOW_END;
  for (const b of bookings) {
    start = Math.min(start, Math.floor(minutesInDay(b.starts_at, dayStr) / 60));
    end = Math.max(end, Math.ceil(minutesInDay(b.ends_at, dayStr) / 60));
  }
  return { start, end };
}

function minutesToTime(totalMin: number) {
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export default function DayOverview({
  rooms,
  visibleRoomIds = null,
  currentUserId = null,
  isAdmin = false,
  onCreateBooking,
  onBookingsChanged,
  refreshKey = 0,
}: {
  rooms: Room[];
  // NULL = appka zobrazí všechny řádky (výchozí). Pole = uživatelova
  // skupina místností omezuje, které řádky se vůbec zobrazí — kódy
  // (R-06 apod.) se ale pořád počítají z plného seznamu `rooms`, ať
  // sedí s tím, co appka ukazuje jinde (Půdorys).
  visibleRoomIds?: string[] | null;
  // Kdo se dívá — ať appka pozná, které rezervace smí přetáhnout/zrušit
  // přímo tady v přehledu (vlastní, nebo cokoliv jako admin).
  currentUserId?: string | null;
  isAdmin?: boolean;
  // Klik na volné místo v kalendáři ("okno") — appka otevře panel dané
  // místnosti s předvyplněným datem a časem, jako v Google Calendari.
  onCreateBooking?: (roomId: string, dateStr: string, startTime: string, endTime: string) => void;
  // Zavolá se po úspěšném přesunu/zrušení rezervace přímo z přehledu, ať
  // se přenačte i zbytek appky (obsazenost na půdorysu, Moje rezervace…).
  onBookingsChanged?: () => void;
  // Zvýší se odjinud v appce po založení/zrušení/úpravě rezervace — ať
  // se i tenhle přehled přenačte, bez nutnosti přepnout den tam a zpět.
  refreshKey?: number;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [date, setDate] = useState(todayLocalStr());
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Otevřená "bublina" s detailem rezervace (kdo, popis, čas) po kliknutí
  // na termín — hlavně pro mobil, kde na title tooltip nikdo neklikne.
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);
  const [dragError, setDragError] = useState<string | null>(null);

  const weekStart = useMemo(() => startOfWeekLocalStr(date), [date]);
  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysLocalStr(weekStart, i)),
    [weekStart]
  );

  const rangeStart = viewMode === "week" ? weekStart : date;
  const rangeEnd = viewMode === "week" ? weekDates[6] : date;

  // Rozdělaný drag se týká konkrétní rezervace — refy, ať pointerup vždy
  // vidí poslední pozici z pointermove (ne zastaralou z uzávěru).
  const draggingRef = useRef<DragState | null>(null);

  // Rozsah osy se mění jen s načtením dat, ne během přetahování.
  const [hoursWindow, setHoursWindow] = useState({ start: WINDOW_START, end: WINDOW_END });
  const loadSeq = useRef(0);
  const loadedRange = useRef("");

  const load = useCallback(async (start: string, end: string) => {
    const seq = ++loadSeq.current;
    const range = `${start}/${end}`;
    const sameRange = loadedRange.current === range;
    if (!sameRange) setLoading(true);
    const data = await fetchBookings(
      createClient(),
      localToIso(start, "00:00"),
      localToIso(addDaysLocalStr(end, 1), "00:00")
    );
    // Mezitím se přepnul den nebo někdo začal táhnout termín: výsledek zahodit.
    if (seq !== loadSeq.current || draggingRef.current) return;
    setLoading(false);
    setLoadError(!data);
    if (data) {
      loadedRange.current = range;
      setBookings(data);
      setHoursWindow(windowFor(start === end ? data : [], start));
    } else if (!sameRange) {
      setBookings([]);
    }
  }, []);

  useEffect(() => {
    load(rangeStart, rangeEnd);
  }, [rangeStart, rangeEnd, load, refreshKey]);

  function shiftRange(delta: number) {
    const step = viewMode === "week" ? delta * 7 : delta;
    setDate((d) => addDaysLocalStr(d, step));
  }

  const hourCount = hoursWindow.end - hoursWindow.start;
  const totalMinutes = hourCount * 60;
  const hours = Array.from({ length: hourCount + 1 }, (_, i) => hoursWindow.start + i);

  function pct(iso: string) {
    const minutes = minutesInDay(iso, date) - hoursWindow.start * 60;
    return Math.min(100, Math.max(0, (minutes / totalMinutes) * 100));
  }

  const today = todayLocalStr();
  // Čára "teď" se kreslí až v prohlížeči a každou minutu se posune.
  const [nowIso, setNowIso] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNowIso(new Date().toISOString());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const nowPct = nowIso && toLocalDateStr(new Date(nowIso)) === date ? pct(nowIso) : null;
  const showNow = nowPct !== null && nowPct > 0 && nowPct < 100;

  // Zasedačky nahoře, stoly pod nimi.
  const visibleRooms = (visibleRoomIds ? rooms.filter((r) => visibleRoomIds.includes(r.id)) : rooms)
    .slice()
    .sort((a, b) => Number(a.type === "space") - Number(b.type === "space"));

  function bookingsForRoomDay(roomId: string, dayStr: string) {
    return bookings
      .filter((b) => b.room_id === roomId && toLocalDateStr(new Date(b.starts_at)) === dayStr)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }

  function canManageBooking(b: Booking) {
    return isAdmin || (currentUserId !== null && b.user_id === currentUserId);
  }

  // Klik na volné místo v řádku dané místnosti — spočítá čas podle
  // vodorovné pozice kliknutí a otevře rezervaci na ten čas (zaokrouhleno
  // na SNAP_MIN). Rezervace uvnitř řádku mají vlastní onClick se
  // stopPropagation, takže sem se probublá jen klik do prázdna.
  function handleTrackClick(e: React.MouseEvent<HTMLDivElement>, room: Room) {
    if (!onCreateBooking) return;
    setDetailBookingId(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const rawMin = p * totalMinutes;
    const snappedMin = Math.round(rawMin / SNAP_MIN) * SNAP_MIN;
    // 23:59 = poslední čas, který umí pole "Do" (24:00 neexistuje).
    const windowEndMin = Math.min(hoursWindow.end * 60, 24 * 60 - 1);
    const startTotalMin = Math.min(hoursWindow.start * 60 + snappedMin, hoursWindow.end * 60 - SNAP_MIN);
    const endTotalMin = Math.min(startTotalMin + DEFAULT_DURATION_MIN, windowEndMin);
    onCreateBooking(room.id, date, minutesToTime(startTotalMin), minutesToTime(endTotalMin));
  }

  // Týden: nabídne hodinu od 9:00, u obsazeného dne až po poslední rezervaci
  // a u dneška ne dřív než teď.
  function handleWeekCellClick(room: Room, dayStr: string, dayBookings: Booking[]) {
    if (!onCreateBooking) return;
    setDetailBookingId(null);
    const taken = dayBookings.map((b) => minutesInDay(b.ends_at, dayStr));
    const nowMin = dayStr === today ? minutesInDay(new Date().toISOString(), dayStr) : 0;
    const earliest = Math.max(9 * 60, nowMin, ...taken);
    const startMin = Math.min(Math.ceil(earliest / SNAP_MIN) * SNAP_MIN, 23 * 60 - SNAP_MIN);
    onCreateBooking(room.id, dayStr, minutesToTime(startMin), minutesToTime(startMin + DEFAULT_DURATION_MIN));
  }

  function handleBlockPointerDown(e: ReactPointerEvent<HTMLDivElement>, b: Booking) {
    e.stopPropagation();
    if (!canManageBooking(b)) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const origStartMs = new Date(b.starts_at).getTime();
    const origEndMs = new Date(b.ends_at).getTime();
    draggingRef.current = {
      bookingId: b.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStartMs,
      durationMs: origEndMs - origStartMs,
      moved: false,
      previewStartMs: origStartMs,
      previewEndMs: origEndMs,
      origRoomId: b.room_id,
      currentRoomId: b.room_id,
      rowOffsetPx: 0,
      overLocked: false,
    };
  }

  function handleTrackPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const dragging = draggingRef.current;
    if (!dragging) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const deltaPx = e.clientX - dragging.startClientX;
    // Počítá se i svislý pohyb, jinak nejde přetáhnout rovně do jiné místnosti.
    if (Math.hypot(deltaPx, e.clientY - dragging.startClientY) > 4) dragging.moved = true;
    if (!dragging.moved) return;
    const deltaMin = (deltaPx / rect.width) * totalMinutes;
    const snappedDeltaMin = Math.round(deltaMin / SNAP_MIN) * SNAP_MIN;

    const windowStartMs = new Date(localToIso(date, minutesToTime(hoursWindow.start * 60))).getTime();
    const windowEndMs = windowStartMs + totalMinutes * 60000;

    let newStart = dragging.origStartMs + snappedDeltaMin * 60000;
    let newEnd = newStart + dragging.durationMs;
    if (newStart < windowStartMs) {
      newStart = windowStartMs;
      newEnd = newStart + dragging.durationMs;
    }
    if (newEnd > windowEndMs) {
      newEnd = windowEndMs;
      newStart = newEnd - dragging.durationMs;
    }
    dragging.previewStartMs = newStart;
    dragging.previewEndMs = newEnd;

    // Zjistit, nad kterým řádkem (místností) je teď kurzor — blok
    // zůstává v DOM ve svém původním řádku (jinak by se ztratil pointer
    // capture), místo toho ho jen vizuálně posuneme svislým transformem
    // do řádku pod kurzorem.
    const hoveredEl = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-room-id]") as HTMLElement | null;
    const hoveredId = hoveredEl?.getAttribute("data-room-id") ?? null;
    dragging.overLocked = !!rooms.find((r) => r.id === hoveredId)?.permanent_occupant;
    if (hoveredEl && hoveredId && !dragging.overLocked) {
      dragging.currentRoomId = hoveredId;
      dragging.rowOffsetPx = hoveredEl.getBoundingClientRect().top - rect.top;
    } else {
      dragging.currentRoomId = dragging.origRoomId;
      dragging.rowOffsetPx = 0;
    }

    setBookings((prev) =>
      prev.map((b) =>
        b.id === dragging.bookingId
          ? { ...b, starts_at: new Date(newStart).toISOString(), ends_at: new Date(newEnd).toISOString() }
          : b
      )
    );
  }

  async function handleTrackPointerUp() {
    const dragging = draggingRef.current;
    if (!dragging) return;
    draggingRef.current = null;

    if (!dragging.moved) {
      // Bylo to jen klepnutí, ne přetažení — ukázat detail rezervace.
      setDetailBookingId(dragging.bookingId);
      return;
    }

    if (dragging.overLocked) {
      setDragError("Tohle místo je trvale obsazené, rezervace zůstala, kde byla.");
      await load(rangeStart, rangeEnd);
      return;
    }

    const roomChanged = dragging.currentRoomId !== dragging.origRoomId;
    if (!roomChanged && dragging.previewStartMs === dragging.origStartMs) return;

    // Optimisticky přeřadit blok do cílové místnosti hned — vizuální
    // svislý posun (rowOffsetPx) končí spolu s draggingRef, takže tenhle
    // krok ho nahradí skutečným přeřazením do správného řádku.
    if (roomChanged) {
      setBookings((prev) =>
        prev.map((b) => (b.id === dragging.bookingId ? { ...b, room_id: dragging.currentRoomId } : b))
      );
    }

    const supabase = createClient();
    const { error } = await supabase
      .from("bookings")
      .update({
        starts_at: new Date(dragging.previewStartMs).toISOString(),
        ends_at: new Date(dragging.previewEndMs).toISOString(),
        ...(roomChanged ? { room_id: dragging.currentRoomId } : {}),
      })
      .eq("id", dragging.bookingId);

    if (error) {
      setDragError(
        bookingErrorText(
          error,
          "V tomto čase je místnost už obsazená — přetažení se nepovedlo.",
          "Přesun se nepodařilo uložit."
        )
      );
      await load(rangeStart, rangeEnd); // vrátit zpátky podle serveru
    } else {
      setDragError(null);
      onBookingsChanged?.();
    }
  }

  function handleTrackPointerCancel() {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    load(rangeStart, rangeEnd);
  }

  async function handleDetailCancel(bookingId: string) {
    if (!confirm("Zrušit tuhle rezervaci?")) return;
    const supabase = createClient();
    const { error } = await supabase.from("bookings").delete().eq("id", bookingId);
    if (error) {
      alert("Rezervaci se nepodařilo zrušit. Zkuste to znovu.");
      return;
    }
    setBookings((prev) => prev.filter((b) => b.id !== bookingId));
    setDetailBookingId(null);
    onBookingsChanged?.();
  }

  const detailBooking = detailBookingId ? bookings.find((b) => b.id === detailBookingId) ?? null : null;

  return (
    <div className="overview-wrap">
      <div className="overview-header">
        <h2 className="font-display section-title">
          {viewMode === "day" ? fmtDayHeader(date) : `${fmtDayHeader(weekStart)} – ${fmtDayHeader(weekDates[6])}`}
        </h2>
        <div className="overview-mode-toggle">
          <button
            className={`btn overview-mode-btn ${viewMode === "day" ? "active" : ""}`}
            onClick={() => {
              setViewMode("day");
              setDetailBookingId(null);
            }}
          >
            Den
          </button>
          <button
            className={`btn overview-mode-btn ${viewMode === "week" ? "active" : ""}`}
            onClick={() => {
              setViewMode("week");
              setDetailBookingId(null);
            }}
          >
            Týden
          </button>
        </div>
        <div className="overview-nav">
          <button
            className="btn overview-nav-btn"
            onClick={() => shiftRange(-1)}
            aria-label={viewMode === "week" ? "Předchozí týden" : "Předchozí den"}
          >
            ◀
          </button>
          <button className="btn overview-nav-btn" onClick={() => setDate(todayLocalStr())}>
            Dnes
          </button>
          <button
            className="btn overview-nav-btn"
            onClick={() => shiftRange(1)}
            aria-label={viewMode === "week" ? "Další týden" : "Další den"}
          >
            ▶
          </button>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              if (!e.target.value) return;
              setDate(e.target.value);
              setDetailBookingId(null);
            }}
          />
        </div>
      </div>

      {viewMode === "day" && onCreateBooking && (
        <p className="overview-hint">
          Klikněte na volné místo v kalendáři a rovnou tam založíte rezervaci. Vlastní
          termín jde přetáhnout na jiný čas i do jiné místnosti, klikem na něj zobrazíte
          kdo a proč ho má.
        </p>
      )}

      {dragError && (
        <p className="form-error" style={{ marginTop: 6 }}>
          {dragError}{" "}
          <button className="btn" style={{ marginLeft: 6 }} onClick={() => setDragError(null)}>
            OK
          </button>
        </p>
      )}

      {viewMode === "day" ? (
        <div className="overview-grid" style={{ "--hours": hourCount } as CSSProperties}>
          <div className="overview-hours">
            <div className="overview-row-label" />
            <div className="overview-row-track">
              {hours.map((h) => (
                <span
                  key={h}
                  className="overview-hour"
                  style={{ left: `${((h - hoursWindow.start) / hourCount) * 100}%` }}
                >
                  {String(h).padStart(2, "0")}
                </span>
              ))}
            </div>
          </div>

          {visibleRooms.map((room) => {
            const roomBookings = bookings.filter((b) => b.room_id === room.id);
            const dragging = draggingRef.current;
            const isDropTarget =
              !!dragging && dragging.moved && dragging.currentRoomId === room.id && dragging.currentRoomId !== dragging.origRoomId;
            const locked = !!room.permanent_occupant;
            return (
              <div className="overview-row" key={room.id} data-room-id={room.id}>
                <div className="overview-row-label">
                  <span className="code">{roomCode(rooms, room)}</span>
                  {locked ? "🔒 " : ""}
                  {room.name}
                </div>
                <div
                  className={`overview-row-track overview-row-track-interactive ${
                    isDropTarget ? "overview-row-track-dragover" : ""
                  }`}
                  data-room-id={room.id}
                  onClick={locked ? undefined : (e) => handleTrackClick(e, room)}
                  onPointerMove={locked ? undefined : handleTrackPointerMove}
                  onPointerUp={locked ? undefined : handleTrackPointerUp}
                  onPointerCancel={locked ? undefined : handleTrackPointerCancel}
                >
                  {locked ? (
                    <div className="overview-locked-block" title={`Trvale obsazeno – ${room.permanent_occupant}`}>
                      🔒 Trvale obsazeno – {room.permanent_occupant}
                    </div>
                  ) : (
                    <>
                  {showNow && <div className="overview-now" style={{ left: `${nowPct}%` }} />}
                  {roomBookings.map((b) => {
                    const left = pct(b.starts_at);
                    const width = Math.max(pct(b.ends_at) - left, 1.5);
                    const who = b.who ?? "Obsazeno";
                    const manageable = canManageBooking(b);
                    const isBeingDragged = dragging?.bookingId === b.id && dragging.moved;
                    const offsetY = isBeingDragged ? dragging!.rowOffsetPx : 0;
                    return (
                      <div
                        key={b.id}
                        className={`overview-block ${room.type} ${b.user_id && b.user_id === currentUserId ? "mine" : ""} ${manageable ? "draggable" : ""} ${
                          isBeingDragged ? "dragging" : ""
                        }`}
                        style={{
                          left: `${left}%`,
                          width: `${width}%`,
                          transform: offsetY ? `translateY(${offsetY}px)` : undefined,
                        }}
                        title={`${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)} · ${who}${
                          b.purpose ? " · " + b.purpose : ""
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!manageable) setDetailBookingId(b.id);
                        }}
                        onPointerDown={(e) => handleBlockPointerDown(e, b)}
                      >
                        <span className="overview-block-label">{who}</span>
                      </div>
                    );
                  })}
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {visibleRooms.length === 0 && (
            <p style={{ color: "#55617a", fontSize: 14, padding: "12px 16px" }}>
              {rooms.length === 0
                ? "Zatím nejsou žádné místnosti."
                : "Pro váš účet zatím nejsou přiřazené žádné místnosti."}
            </p>
          )}
        </div>
      ) : (
        <div className="table-scroll">
          <table className="admin-table week-table">
            <thead>
              <tr>
                <th>Místnost</th>
                {weekDates.map((d) => (
                  <th key={d} className={d === today ? "week-today" : ""}>
                    {fmtDayHeader(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRooms.map((room) => {
                const locked = !!room.permanent_occupant;
                return (
                <tr key={room.id}>
                  <td className="week-room-label">
                    <span className="code">{roomCode(rooms, room)}</span> {locked ? "🔒 " : ""}
                    {room.name}
                  </td>
                  {weekDates.map((d) => {
                    if (locked) {
                      return (
                        <td
                          key={d}
                          className={`week-cell week-cell-locked ${d === today ? "week-today" : ""}`}
                        >
                          <div
                            className="week-cell-locked-inner"
                            title={`Trvale obsazeno – ${room.permanent_occupant}`}
                          >
                            🔒 {room.permanent_occupant}
                          </div>
                        </td>
                      );
                    }
                    const dayBookings = bookingsForRoomDay(room.id, d);
                    return (
                      <td
                        key={d}
                        className={`week-cell ${d === today ? "week-today" : ""} ${
                          onCreateBooking ? "week-cell-clickable" : ""
                        }`}
                        onClick={() => handleWeekCellClick(room, d, dayBookings)}
                      >
                        {dayBookings.length === 0 ? (
                          <span className="week-cell-empty">—</span>
                        ) : (
                          dayBookings.map((b) => {
                            const who = b.who ?? "Obsazeno";
                            return (
                              <div
                                key={b.id}
                                className={`week-cell-booking ${room.type} ${
                                  b.user_id && b.user_id === currentUserId ? "mine" : ""
                                }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailBookingId(b.id);
                                }}
                                title={`${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)} · ${who}${
                                  b.purpose ? " · " + b.purpose : ""
                                }`}
                              >
                                {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)}
                                <br />
                                {who}
                                {b.purpose && (
                                  <>
                                    <br />
                                    <span className="week-cell-purpose">{b.purpose}</span>
                                  </>
                                )}
                              </div>
                            );
                          })
                        )}
                      </td>
                    );
                  })}
                </tr>
                );
              })}
              {visibleRooms.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ color: "#55617a" }}>
                    {rooms.length === 0
                      ? "Zatím nejsou žádné místnosti."
                      : "Pro váš účet zatím nejsou přiřazené žádné místnosti."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {loadError && (
        <p className="form-error">Obsazenost se nepodařilo načíst. Zkuste obnovit stránku.</p>
      )}
      {loading && <p style={{ fontSize: 12, color: "#55617a", marginTop: 6 }}>Načítám…</p>}

      {detailBooking && (
        <div className="overview-detail-overlay" onClick={() => setDetailBookingId(null)}>
          <div className="overview-detail-card" onClick={(e) => e.stopPropagation()}>
            <div className="overview-detail-time">
              {fmtDay(detailBooking.starts_at)} · {fmtTime(detailBooking.starts_at)}–{fmtTime(detailBooking.ends_at)}
            </div>
            <div className="overview-detail-who">
              {detailBooking.who ?? "Obsazeno"}
            </div>
            {detailBooking.purpose && (
              <div className="overview-detail-purpose">{detailBooking.purpose}</div>
            )}
            <div className="overview-detail-actions">
              {canManageBooking(detailBooking) && (
                <button className="cancel" onClick={() => handleDetailCancel(detailBooking.id)}>
                  Zrušit rezervaci
                </button>
              )}
              <button className="btn" onClick={() => setDetailBookingId(null)}>
                Zavřít
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
