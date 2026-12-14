function dateParts(value: string | number, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const get = (key: string) => Number(parts.find((p) => p.type === key)!.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}
const daysInMonth = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();
export function customerRelationship(
  createdAt: string,
  timezone: string,
  now = Date.now(),
) {
  const start = dateParts(createdAt, timezone),
    end = dateParts(now, timezone);
  const days = Math.max(
    0,
    Math.floor(
      (Date.UTC(end.y, end.m - 1, end.d) -
        Date.UTC(start.y, start.m - 1, start.d)) /
        86400000,
    ),
  );
  let months = (end.y - start.y) * 12 + end.m - start.m;
  if (end.d < Math.min(start.d, daysInMonth(end.y, end.m))) months--;
  months = Math.max(0, months);
  const years = Math.floor(months / 12),
    remaining = months % 12;
  const monthText = (n: number) => `${n} ${n === 1 ? "mês" : "meses"}`;
  const elapsed = years
    ? `há ${years} ${years === 1 ? "ano" : "anos"}${remaining ? ` e ${monthText(remaining)}` : ""}`
    : months
      ? `há ${monthText(months)}`
      : days
        ? `há ${days} ${days === 1 ? "dia" : "dias"}`
        : "hoje";
  return {
    since: `Cliente desde ${new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(createdAt))}`,
    elapsed,
  };
}
