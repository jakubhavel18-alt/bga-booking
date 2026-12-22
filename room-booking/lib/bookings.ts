import type { SupabaseClient } from "@supabase/supabase-js";
import type { Booking } from "@/lib/types";

// Rezervace pro kalendář. Funkce v databázi sama vynechá jméno a účel, když
// je dotyčný nemá vidět. Vrací null při chybě, ať appka nesmaže, co už ukazuje.
export async function fetchBookings(
  supabase: SupabaseClient,
  rangeStart: string,
  rangeEnd: string | null = null
): Promise<Booking[] | null> {
  const { data, error } = await supabase.rpc("get_bookings", {
    range_start: rangeStart,
    range_end: rangeEnd,
  });
  if (error) {
    console.error("get_bookings", error.message);
    return null;
  }
  return data as Booking[];
}

export const isConflict = (error: { code?: string }) => error.code === "23P01";

// P0001 = pravidlo z databáze (check_booking_rules), jeho text je česky pro uživatele.
export function bookingErrorText(
  error: { code?: string; message: string },
  conflict: string,
  fallback: string
): string {
  if (isConflict(error)) return conflict;
  return error.code === "P0001" ? error.message : fallback;
}
