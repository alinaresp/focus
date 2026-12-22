// Fechas de tarjeta: un día `AAAA-MM-DD` (sin zona, D25) como «24 dic», con la hora si la hay. Se
// interpreta en UTC solo para formatear: el día no cambia con la zona del navegador.
const DAY = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });

export function formatDay(day: string, time: string | null): string {
  const [year, month, date] = day.split("-").map(Number);
  const text = DAY.format(Date.UTC(year!, month! - 1, date!)).replace(".", "");
  return time === null ? text : `${text} · ${time}`;
}
