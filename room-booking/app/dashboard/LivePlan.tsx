"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { FLOORS } from "@/lib/floors";
import { isLocked } from "@/lib/availability";
import type { FloorplanLabel, Room } from "@/lib/types";
import { STATUS_TEXT, shortName, type PlanStatus } from "./plan-shared";

// 3D knihovna je velká, stáhne se až ve chvíli, kdy je model na obrazovce.
const Building3D = dynamic(() => import("./Building3D"), { ssr: false });

// Živý půdorys: místnosti svítí podle stejného času jako karty vedle.
export default function LivePlan({
  rooms,
  labels,
  floor,
  at,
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
  // Čas, pro který obsazenost platí. Podle něj svítí i slunce v 3D.
  at: number;
  onFloor: (floor: number) => void;
  statusOf: (room: Room) => PlanStatus;
  // Místnosti, které neodpovídají výběru počtu lidí, ustoupí do pozadí.
  dimmed: (room: Room) => boolean;
  focusId: string | null;
  onFocus: (roomId: string | null) => void;
  onPick: (room: Room) => void;
}) {
  const info = FLOORS.find((f) => f.value === floor) ?? FLOORS[0];
  const [mode, setMode] = useState<"3d" | "plan">("3d");
  const [whole, setWhole] = useState(true);
  const [seen, setSeen] = useState(false);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setSeen(true);
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const all = mode === "3d" && whole;

  return (
    <section className="lp" aria-label="Budova" ref={section}>
      <div className="lv-seg lp-floors">
        {mode === "3d" && (
          <button type="button" aria-pressed={all} onClick={() => setWhole(true)}>
            Budova
          </button>
        )}
        {FLOORS.map((f) => {
          const free = rooms.filter(
            (r) => r.floor === f.value && !dimmed(r) && statusOf(r) === "free"
          ).length;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={!all && floor === f.value}
              onClick={() => {
                setWhole(false);
                onFloor(f.value);
              }}
            >
              {f.label}
              <span className={`lp-count ${free ? "" : "none"}`} title={`Volných: ${free}`}>
                {free}
              </span>
            </button>
          );
        })}
      </div>
      {mode === "3d" ? (
        <div className="b3-frame">
          {seen && (
            <Building3D
              rooms={rooms}
              floor={whole ? null : floor}
              at={at}
              statusOf={statusOf}
              dimmed={dimmed}
              focusId={focusId}
              onFocus={onFocus}
              onFloor={(f) => {
                setWhole(false);
                onFloor(f);
              }}
              onPick={onPick}
              onFail={() => setMode("plan")}
            />
          )}
        </div>
      ) : (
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
      )}
      <div className="lp-foot">
      <p className="lp-legend">
        <i className="free" /> volné <i className="busy" /> obsazené <i className="mine" /> vaše
      </p>
        <div className="lv-seg lp-mode" role="group" aria-label="Zobrazení budovy">
          <button type="button" aria-pressed={mode === "3d"} onClick={() => setMode("3d")}>
            3D
          </button>
          <button type="button" aria-pressed={mode === "plan"} onClick={() => setMode("plan")}>
            Půdorys
          </button>
        </div>
      </div>
    </section>
  );
}
