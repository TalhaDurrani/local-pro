const pakistan = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function parts(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return Object.fromEntries(pakistan.formatToParts(date).map(part => [part.type, part.value]));
}
export function formatPakistanDate(value: string | Date): string {
  const p = parts(value);
  return p ? `${p.year}-${p.month}-${p.day}` : "—";
}
export function formatPakistanTimestamp(value: string | Date): string {
  const p = parts(value);
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} PKT` : "—";
}
