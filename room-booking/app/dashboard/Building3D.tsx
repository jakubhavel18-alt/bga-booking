"use client";

import { useEffect, useRef, useState } from "react";
import { createBuildingScene, type SceneState } from "@/lib/building-scene";
import { FLOORS } from "@/lib/floors";
import { INTERIOR } from "@/lib/building-interior";
import { sunPosition } from "@/lib/sun";
import { knownCapacity } from "@/lib/availability";
import type { Room } from "@/lib/types";
import { STATUS_TEXT, shortName, type PlanStatus } from "./plan-shared";

// V modelu je z obrázku jasné, že jde o zasedačku: "Zasedačka dole velká
// (otevřená)" -> "Dole velká".
function modelName(room: Room) {
  const short = shortName(room)
    .replace(/^zasedačka\s+/i, "")
    .replace(/\s*\(.*\)$/, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
}

// Obal 3D scény: popisky jsou obyčejná tlačítka nad plátnem, ať jdou číst
// i ovládat klávesnicí.
export default function Building3D({
  rooms,
  floor,
  at,
  statusOf,
  dimmed,
  focusId,
  onFocus,
  onFloor,
  freeOn,
  describe,
  onPick,
  onFail,
}: {
  rooms: Room[];
  floor: number | null;
  at: number;
  statusOf: (room: Room) => PlanStatus;
  dimmed: (room: Room) => boolean;
  focusId: string | null;
  onFocus: (roomId: string | null) => void;
  // null = zpátky na celou budovu
  onFloor: (floor: number | null) => void;
  freeOn: (floor: number) => number;
  describe: (room: Room) => string;
  onPick: (room: Room) => void;
  onFail: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const scene = useRef<ReturnType<typeof createBuildingScene> | null>(null);
  const placed = rooms.filter((r) => r.floor !== null && FLOORS.some((f) => f.value === r.floor));
  // Scéna se staví znovu jen při změně místností, ne při každém překreslení.
  const layoutKey = JSON.stringify(
    placed.map((r) => [r.id, r.floor, r.pos_x, r.pos_y, r.pos_w, r.pos_h, r.type, r.capacity])
  );
  const latest = useRef({ placed, onFail });
  latest.current = { placed, onFail };

  const [hoverFloor, setHoverFloor] = useState<number | null>(null);
  const night = sunPosition(at).altitude < -0.15;
  const status: SceneState["status"] = {};
  for (const r of placed) status[r.id] = { status: statusOf(r), dim: dimmed(r) };
  const state: SceneState = { floor, at, focusId, hoverFloor: floor === null ? hoverFloor : null, status };
  const stateRef = useRef(state);
  stateRef.current = state;
  const stateKey = JSON.stringify(state);

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    if (!el || !box) return;
    let made: ReturnType<typeof createBuildingScene>;
    try {
      made = createBuildingScene(
        el,
        latest.current.placed.map((r) => ({
          id: r.id,
          floor: r.floor as number,
          x: r.pos_x,
          y: r.pos_y,
          w: r.pos_w ?? 9,
          h: r.pos_h ?? 8,
          desk: r.type === "space",
          seats: knownCapacity(r) ?? 4,
        })),
        (project, floorPoint) => {
          labels.current.forEach((label, id) => {
            if (id.startsWith("floor-")) {
              // V celé budově stojí název vedle svého patra, v jednom patře
              // se seznam srovná pod sebe jako ovladač ve výtahu.
              const value = Number(id.slice(6));
              const y =
                stateRef.current.floor === null
                  ? floorPoint(value).y
                  : box.clientHeight - 34 - value * 46;
              label.style.transform = `translateY(${y.toFixed(1)}px) translateY(-50%)`;
              return;
            }
            const p = project(id);
            // Popisek nesmí vyjet z okraje plátna.
            const half = label.offsetWidth / 2 + 6;
            const x = Math.max(half, Math.min(box.clientWidth - half, p.x));
            label.style.setProperty("--pin", `${(p.x - x).toFixed(1)}px`);
            label.style.transform = `translate(${x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
            label.style.visibility = p.visible ? "visible" : "hidden";
          });
        }
      );
    } catch {
      // Bez WebGL zůstane obyčejný půdorys.
      latest.current.onFail();
      return;
    }
    scene.current = made;
    made.update(stateRef.current);
    const observer = new ResizeObserver(() => made.resize(box.clientWidth, box.clientHeight));
    observer.observe(box);
    const lost = (e: Event) => {
      e.preventDefault();
      latest.current.onFail();
    };
    el.addEventListener("webglcontextlost", lost);
    return () => {
      el.removeEventListener("webglcontextlost", lost);
      observer.disconnect();
      made.dispose();
      scene.current = null;
    };
  }, [layoutKey]);

  useEffect(() => scene.current?.update(stateRef.current), [stateKey]);

  const press = useRef<{ x: number; last: number; moved: boolean } | null>(null);
  const [turning, setTurning] = useState(false);
  const at2d = (e: React.PointerEvent) => {
    const r = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const stop = () => {
    press.current = null;
    setTurning(false);
    scene.current?.release();
  };

  return (
    <div className={`b3 ${turning ? "turning" : ""} ${night ? "night" : ""} ${
        hoverFloor !== null || focusId ? "pointing" : ""
      }`} ref={wrap}>
      <canvas
        ref={canvas}
        role="img"
        aria-label="3D model budovy s obsazeností místností. Stejné údaje jsou v seznamu místností."
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          press.current = { x: e.clientX, last: e.clientX, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p) {
            if (!p.moved && Math.abs(e.clientX - p.x) < 6) return;
            if (!p.moved) {
              p.moved = true;
              setTurning(true);
              onFocus(null);
            }
            scene.current?.drag(e.clientX - p.last);
            p.last = e.clientX;
          } else if (e.pointerType === "mouse") {
            const hit = scene.current?.pick(...at2d(e));
            const id = hit?.room ?? null;
            if (id !== focusId) onFocus(id);
            setHoverFloor(floor === null ? (hit?.floor ?? null) : null);
          }
        }}
        onPointerUp={(e) => {
          const p = press.current;
          stop();
          if (!p || p.moved) return;
          const hit = scene.current?.pick(...at2d(e));
          if (!hit) return;
          setHoverFloor(null);
          const room = placed.find((r) => r.id === hit.room);
          // Stoly jsou v pohledu na celou budovu moc malé, otevřou patro.
          if (room && (floor !== null || room.type === "meeting_room")) onPick(room);
          else if (floor === null && hit.floor !== null) onFloor(hit.floor);
          else if (floor !== null && hit.floor === null) onFloor(null);
        }}
        onPointerCancel={stop}
        onPointerLeave={() => {
          if (press.current) return;
          onFocus(null);
          setHoverFloor(null);
        }}
      />
      <div className={`b3-rail ${floor === null ? "" : "stacked"}`} role="group" aria-label="Patro">
        {FLOORS.map((f) => {
          const free = freeOn(f.value);
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={floor === f.value}
              className={hoverFloor === f.value ? "on" : ""}
              ref={(el) => {
                if (el) labels.current.set(`floor-${f.value}`, el);
                else labels.current.delete(`floor-${f.value}`);
              }}
              onMouseEnter={() => setHoverFloor(f.value)}
              onMouseLeave={() => setHoverFloor(null)}
              onClick={() => onFloor(floor === f.value ? null : f.value)}
            >
              <strong>{f.label}</strong>
              <span>Volno: {free}</span>
            </button>
          );
        })}
      </div>
      {floor !== null && (
        <button type="button" className="b3-back" onClick={() => onFloor(null)}>
          Celá budova
        </button>
      )}
      {floor !== null &&
        INTERIOR[floor]?.spots.map((spot) => (
          <span
            key={spot.id}
            className="b3-spot"
            ref={(el) => {
              if (el) {
                labels.current.set(spot.id, el);
                scene.current?.update(stateRef.current);
              } else labels.current.delete(spot.id);
            }}
          >
            {spot.name}
          </span>
        ))}
      {placed
        .filter((r) => (floor === null ? r.id === focusId : r.floor === floor))
        // Sousední popisky mají různě dlouhou linku, ať se nepřekrývají.
        .sort((a, b) => a.type.localeCompare(b.type) || a.pos_y - b.pos_y)
        .map((room, i) => {
          const s = statusOf(room);
          return (
            <button
              key={room.id}
              type="button"
              className={`b3-label ${s} ${room.type} ${i % 2 ? "" : "high"} ${dimmed(room) ? "dim" : ""} ${
                focusId === room.id ? "focus" : ""
              }`}
              ref={(el) => {
                if (el) {
                  labels.current.set(room.id, el);
                  // Nový popisek dostane polohu hned v dalším snímku.
                  scene.current?.update(stateRef.current);
                } else labels.current.delete(room.id);
              }}
              aria-label={`${room.name.trim()}, ${STATUS_TEXT[s]}`}
              onMouseEnter={() => onFocus(room.id)}
              onMouseLeave={() => onFocus(null)}
              onClick={() => onPick(room)}
            >
              <strong>{modelName(room)}</strong>
              {room.type === "meeting_room" && <span>{describe(room)}</span>}
            </button>
          );
        })}
    </div>
  );
}
