export const cpfDigits = (value: string) => value.replace(/[^0-9]/g, "")
export function validCpf(value: string) {
  const digits = cpfDigits(value)
  if (!/^[0-9]{11}$/.test(digits) || /^([0-9])\1{10}$/.test(digits)) return false
  for (let position = 9; position <= 10; position++) {
    let sum = 0
    for (let i = 0; i < position; i++) sum += Number(digits[i]) * (position + 1 - i)
    const check = (sum * 10) % 11
    if (Number(digits[position]) !== (check === 10 ? 0 : check)) return false
  }
  return true
}
export const maskedCpf = (value: string | null | undefined) => value ? `***.***.***-${value.slice(-2)}` : null
export function customerCode(number: number) {
  if (!Number.isInteger(number) || number <= 0) throw new Error("Invalid customer code")
  return `CLI-${String(number).padStart(6, "0")}`
}
export function localToday(timezone: string, now: number) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now))
  const get = (type: string) => parts.find(p => p.type === type)!.value
  return `${get("year")}-${get("month")}-${get("day")}`
}
