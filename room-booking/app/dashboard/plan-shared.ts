import type { Room } from "@/lib/types";

export type PlanStatus = "free" | "short" | "busy" | "mine" | "locked";

export const STATUS_TEXT: Record<PlanStatus, string> = {
  free: "volné",
  short: "volné jen na část doby",
  busy: "obsazené",
  mine: "vaše rezervace",
  locked: "trvale obsazené",
};

// "Cowork 1.2 - tichá zóna" -> "1.2", ať se popisek vejde na malý stůl.
export function shortName(room: Room) {
  if (room.type !== "space") return room.name.trim();
  return room.name.match(/\d+(\.\d+)?/)?.[0] ?? room.name.trim();
}
