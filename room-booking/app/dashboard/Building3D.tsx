"use client";

import { useEffect, useRef, useState } from "react";
import { createBuildingScene, type SceneState } from "@/lib/building-scene";
import { FLOORS } from "@/lib/floors";
import { knownCapacity } from "@/lib/availability";
import type { Room } from "@/lib/types";
import { STATUS_TEXT, shortName, type PlanStatus } from "./plan-shared";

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
  onFloor: (floor: number) => void;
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

  const status: SceneState["status"] = {};
  for (const r of placed) status[r.id] = { status: statusOf(r), dim: dimmed(r) };
  const state: SceneState = { floor, at, focusId, status };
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
            const p = id.startsWith("floor-") ? floorPoint(Number(id.slice(6))) : project(id);
            // Popisek nesmí vyjet z okraje plátna.
            const half = label.offsetWidth / 2 + 6;
            const x = Math.max(half, Math.min(box.clientWidth - half, p.x));
            label.style.transform = `translate(${x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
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
    <div className={`b3 ${turning ? "turning" : ""}`} ref={wrap}>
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
            const id = scene.current?.pick(...at2d(e)) ?? null;
            if (id !== focusId) onFocus(id);
          }
        }}
        onPointerUp={(e) => {
          const p = press.current;
          stop();
          if (!p || p.moved) return;
          const room = placed.find((r) => r.id === scene.current?.pick(...at2d(e)));
          if (room) onPick(room);
        }}
        onPointerCancel={stop}
        onPointerLeave={() => !press.current && onFocus(null)}
      />
      {floor === null &&
        FLOORS.map((f) => (
          <button
            key={f.value}
            type="button"
            className="b3-floor"
            ref={(el) => {
              if (el) labels.current.set(`floor-${f.value}`, el);
              else labels.current.delete(`floor-${f.value}`);
            }}
            onClick={() => onFloor(f.value)}
          >
            {f.label}
          </button>
        ))}
      {placed
        .filter((r) => (floor === null ? r.id === focusId : r.floor === floor))
        .map((room) => {
          const s = statusOf(room);
          return (
            <button
              key={room.id}
              type="button"
              className={`b3-label ${s} ${room.type} ${dimmed(room) ? "dim" : ""} ${focusId === room.id ? "focus" : ""}`}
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
              {shortName(room)}
            </button>
          );
        })}
    </div>
  );
}
