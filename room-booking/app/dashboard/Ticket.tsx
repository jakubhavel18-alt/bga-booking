"use client";

import { useEffect, useRef, useState } from "react";
import { bookingIcs } from "@/lib/ics";
import { fmtDay, fmtTime } from "@/lib/date";
import { floorLabel } from "@/lib/floors";
import type { Room } from "@/lib/types";

export interface TicketData {
  id: string;
  room: Room;
  start: number;
  end: number;
}

// Potvrzení rezervace: "vstupenka", ze které jde rovnou uložit termín do
// kalendáře nebo rezervaci vzít zpátky.
export default function Ticket({
  ticket,
  onClose,
  onUndo,
}: {
  ticket: TicketData;
  onClose: () => void;
  onUndo: () => Promise<boolean>;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoFailed, setUndoFailed] = useState(false);
  useEffect(() => closeRef.current?.focus(), []);

  const startIso = new Date(ticket.start).toISOString();
  const endIso = new Date(ticket.end).toISOString();
  const place = ticket.room.floor === null ? "" : floorLabel(ticket.room.floor);

  function saveToCalendar() {
    const ics = bookingIcs({
      id: ticket.id,
      title: `Business Gate: ${ticket.room.name.trim()}`,
      location: ["Business Gate", place, ticket.room.name.trim()].filter(Boolean).join(", "),
      start: ticket.start,
      end: ticket.end,
    });
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "rezervace.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="ticket-overlay" onClick={onClose}>
      <div
        className="ticket"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ticket-top">
          <svg className="ticket-check" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="15" />
            <path d="M9.5 16.5l4.5 4.5 9-10" />
          </svg>
          <p className="ticket-kicker">Rezervováno</p>
          <h2 id="ticket-title">{ticket.room.name}</h2>
          {place && <p className="ticket-place">{place}</p>}
        </div>
        <div className="ticket-cut" aria-hidden="true" />
        <div className="ticket-bottom">
          <p className="ticket-day">{fmtDay(startIso)}</p>
          <p className="ticket-time">
            {fmtTime(startIso)}–{fmtTime(endIso)}
          </p>
          <div className="ticket-actions">
            <button type="button" className="lv-btn" onClick={saveToCalendar}>
              Uložit do kalendáře
            </button>
            <button type="button" className="lv-btn dark" ref={closeRef} onClick={onClose}>
              Hotovo
            </button>
          </div>
          <button
            type="button"
            className="ticket-undo"
            disabled={undoing}
            onClick={async () => {
              setUndoing(true);
              setUndoFailed(false);
              if (!(await onUndo())) setUndoFailed(true);
              setUndoing(false);
            }}
          >
            {undoing ? "Ruším…" : "Vzít zpátky"}
          </button>
          {undoFailed && (
            <p className="lv-error" role="alert">
              Rezervaci se nepodařilo zrušit. Zkuste to v Moje rezervace.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
