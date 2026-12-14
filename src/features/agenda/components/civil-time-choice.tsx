"use client"
import { useEffect, useRef, useState } from "react"
import { Choice } from "@/features/checkout/components/fields"
type Resolution = { occurrences: { occurrence: number; instant: string; offsetMinutes: number }[] }
export function CivilTimeChoice({ date, time, timezone, value, onChange, disabled, label = "Este horário ocorre duas vezes. Escolha a ocorrência" }: { date: string; time: string; timezone: string; value: string; onChange: (value: string) => void; disabled?: boolean; label?: string }) {
  const [result, setResult] = useState<{ key: string; data: Resolution } | null>(null)
  const callback = useRef(onChange)
  useEffect(() => { callback.current = onChange }, [onChange])
  const key = `${timezone}|${date}T${time}`
  useEffect(() => {
    const abort = new AbortController()
    if (disabled || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return
    const timer = setTimeout(() => { void (async () => {
      try {
        const response = await fetch("/api/agenda/local-time", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, time }), signal: abort.signal })
        if (response.ok) {
          const data: Resolution = await response.json()
          if (!abort.signal.aborted) {
            setResult({ key, data })
            if (value && !data.occurrences.some(row => String(row.offsetMinutes) === value)) callback.current("")
          }
        }
      } catch { /* Definitive preview/save still validates time on the server. */ }
    })() }, 200)
    return () => { clearTimeout(timer); abort.abort() }
  }, [date, time, key, value, disabled])
  if (result?.key !== key) return null
  return <CivilTimeOptions result={result.data} value={value} onChange={onChange} disabled={disabled} label={label} />
}
export function CivilTimeOptions({ result, value, onChange, disabled, label }: { result: Resolution; value: string; onChange: (value: string) => void; disabled?: boolean; label: string }) {
  if (!result.occurrences.length) return <p role="alert" className="text-xs text-destructive">Este horário não existe no fuso da barbearia. Escolha outro horário.</p>
  if (result.occurrences.length !== 2) return null
  return <Choice label={label} value={value} required disabled={disabled} onChange={event => onChange(event.target.value)}><option value="">Escolha</option>{result.occurrences.map(row => <option key={row.instant} value={String(row.offsetMinutes)}>{row.occurrence === 1 ? "Primeira ocorrência" : "Segunda ocorrência"}</option>)}</Choice>
}
