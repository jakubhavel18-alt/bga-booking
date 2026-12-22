"use client";

import { FLOORS } from "@/lib/floors";
import { isLocked } from "@/lib/availability";
import type { FloorplanLabel, Room } from "@/lib/types";

export type PlanStatus = "free" | "short" | "busy" | "mine" | "locked";

const STATUS_TEXT: Record<PlanStatus, string> = {
  free: "volné",
  short: "volné jen na část doby",
  busy: "obsazené",
  mine: "vaše rezervace",
  locked: "trvale obsazené",
};

// "Cowork 1.2 - tichá zóna" -> "1.2", ať se popisek vejde na malý stůl.
function shortName(room: Room) {
  if (room.type !== "space") return room.name.trim();
  return room.name.match(/\d+(\.\d+)?/)?.[0] ?? room.name.trim();
}

// Živý půdorys: místnosti svítí podle stejného času jako karty vedle.
export default function LivePlan({
  rooms,
  labels,
  floor,
  onFloor,
  statusOf,
  dimmed,
  focusId,
  onFocus,
  onPick,
}: {
  rooms: Room[];
  labels: FloorplanLabel[];
  floor: number;
  onFloor: (floor: number) => void;
  statusOf: (room: Room) => PlanStatus;
  // Místnosti, které neodpovídají výběru počtu lidí, ustoupí do pozadí.
  dimmed: (room: Room) => boolean;
  focusId: string | null;
  onFocus: (roomId: string | null) => void;
  onPick: (room: Room) => void;
}) {
  const info = FLOORS.find((f) => f.value === floor) ?? FLOORS[0];
  return (
    <section className="lp" aria-label="Půdorys">
      <div className="lv-seg lp-floors">
        {FLOORS.map((f) => {
          const free = rooms.filter(
            (r) => r.floor === f.value && !dimmed(r) && statusOf(r) === "free"
          ).length;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={floor === f.value}
              onClick={() => onFloor(f.value)}
            >
              {f.label}
              <span className={`lp-count ${free ? "" : "none"}`} title={`Volných: ${free}`}>
                {free}
              </span>
            </button>
          );
        })}
      </div>
      <div className="lp-canvas" style={{ aspectRatio: info.aspect }}>
        {FLOORS.map((f) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={f.value}
            src={f.svg}
            alt={f.value === floor ? `Půdorys, ${f.label}` : ""}
            className={f.value === floor ? "on" : ""}
            draggable={false}
          />
        ))}
        {rooms
          .filter((r) => r.floor === floor)
          .map((room) => {
            const status = statusOf(room);
            return (
              <button
                key={room.id}
                type="button"
                className={`lp-room ${status} ${room.type} ${dimmed(room) ? "dim" : ""} ${
                  focusId === room.id ? "focus" : ""
                } ${room.label_rotated ? "rot" : ""}`}
                style={{
                  left: `${room.pos_x}%`,
                  top: `${room.pos_y}%`,
                  width: `${room.pos_w ?? 9}%`,
                  height: `${room.pos_h ?? 8}%`,
                }}
                aria-label={`${room.name.trim()}, ${STATUS_TEXT[status]}`}
                title={isLocked(room) ? `Trvale obsazeno: ${room.permanent_occupant}` : room.name}
                onMouseEnter={() => onFocus(room.id)}
                onMouseLeave={() => onFocus(null)}
                onClick={() => onPick(room)}
              >
                <span>{shortName(room)}</span>
              </button>
            );
          })}
        {labels
          .filter((l) => l.floor === floor)
          .map((l) => (
            <span key={l.id} className="lp-label" style={{ left: `${l.pos_x}%`, top: `${l.pos_y}%` }}>
              {l.text}
            </span>
          ))}
      </div>
      <p className="lp-legend">
        <i className="free" /> volné <i className="busy" /> obsazené <i className="mine" /> vaše
      </p>
    </section>
  );
}
