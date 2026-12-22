// Přibližná poloha slunce pro Česko (chyba do pár stupňů, na stíny v modelu
// stačí). Azimut 0 = sever, 90 = východ, vše v radiánech.
const LAT = (50 * Math.PI) / 180;
const LON = 18;

export function sunPosition(ms: number): { altitude: number; azimuth: number } {
  const d = new Date(ms);
  const day = (ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000;
  const decl = ((-23.44 * Math.PI) / 180) * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const solarHour = d.getUTCHours() + d.getUTCMinutes() / 60 + LON / 15;
  const h = ((solarHour - 12) * 15 * Math.PI) / 180;
  const altitude = Math.asin(
    Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(h)
  );
  const azimuth =
    Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)) + Math.PI;
  return { altitude, azimuth };
}
