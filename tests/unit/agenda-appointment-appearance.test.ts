import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { appointmentAppearance } from "@/features/agenda/appointment-appearance"
import { AppointmentCard } from "@/features/agenda/components/appointment-card"
import { AgendaGrid } from "@/features/agenda/components/agenda-grid"
import { AgendaScreen } from "@/features/agenda/components/agenda-screen"
import { AgendaController } from "@/features/agenda/controller"
import { AgendaHttp } from "@/features/agenda/http"
import styles from "@/features/agenda/components/appointment-status.module.css"
import type { Appointment, Status } from "@/features/agenda/types"
import { agendaBootstrap, appointment } from "../setup/agenda-interface"

vi.mock("@/components/ui/sidebar", () => ({ SidebarTrigger: () => null }))
const css = readFileSync("src/features/agenda/components/appointment-status.module.css", "utf8")
const globalCss = readFileSync("src/app/globals.css", "utf8")
const cases = [
  ["SCHEDULED", "Agendado", styles.scheduled],
  ["CONFIRMED", "Confirmado", styles.confirmed],
  ["IN_PROGRESS", "Em atendimento", styles.inProgress],
  ["COMPLETED", "Concluído", styles.completed],
  ["CANCELED", "Cancelado", styles.canceled],
  ["NO_SHOW", "Não compareceu", styles.neutral],
] as const
const render = (row: Appointment, canEdit = false) => renderToStaticMarkup(createElement(AppointmentCard, { appointment: row, timezone: "UTC", onClick: vi.fn(), canEdit, onEditItem: vi.fn() }))

describe("Agenda: semantic appointment appearance", () => {
  it.each(cases)("%s uses its centralized token and readable text badge", (status, label, token) => {
    const html = render(appointment({ status }))
    expect(appointmentAppearance(status).card).toContain(token)
    expect(html).toContain(token)
    expect(html).toContain(`data-appointment-status="${status}"`)
    expect(html).toContain(`${styles.badge}">${label}</div>`)
    expect(html).toContain(`Abrir atendimento de Walk-in · ${label}`)
    expect(html).not.toContain("hover:bg-secondary")
  })
  it.each(["UNKNOWN", "__proto__", "constructor"])("unknown status %s falls back to a safe neutral label", status => {
    expect(appointmentAppearance(status)).toMatchObject({ card: `${styles.card} ${styles.neutral}`, label: "Status indisponível" })
    expect(render(appointment({ status: status as Status }))).toContain("Status indisponível")
  })
  it.each(["SCHEDULED", "CONFIRMED", "COMPLETED"] as const)("overlap retains %s, status stripe and badge, adding only orange perimeter/indicator", status => {
    const row = appointment({ status })
    row.entries[0].overlap = { authorizedBy: "Owner fixture", authorizedAt: "2026-11-01T10:00:00Z", reason: "Authorized fixture" }
    const html = render(row)
    expect(html).toContain(appointmentAppearance(status).card)
    expect(html).toContain(styles.overlap)
    expect(html).toContain(`>${appointmentAppearance(status).label}</div>`)
    expect(html).toContain('title="Encaixe autorizado — atendimentos simultâneos"')
    expect(html).toContain("Encaixe</button>")
    expect(css).toMatch(/\.overlap\s*\{ border-color: hsl\(var\(--primary\)\); \}/)
    expect(css).toContain("box-shadow: inset 3px 0 0 hsl(var(--appointment-tone))")
  })
  it.each(["day", "week", "list"] as const)("%s renders the same appearance with one/multiple professionals", async mode => {
    for (const count of [1, 3]) {
      const day = agendaBootstrap()
      day.professionals = Array.from({ length: count }, (_, i) => ({ id: i ? `pro-${i}` : "pro", name: `Professional ${i}` }))
      day.appointments.items = cases.map(([status], index) => appointment({ id: `appointment-${index}`, status, entries: [{ ...appointment().entries[0], startsAt: `2026-11-02T${String(8 + index).padStart(2, "0")}:00:00Z`, endsAt: `2026-11-02T${String(8 + index).padStart(2, "0")}:30:00Z`, releasedAt: ["CANCELED", "NO_SHOW"].includes(status) ? "2026-11-02T15:00:00Z" : null }] }))
      const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(day))
      const controller = new AgendaController(new AgendaHttp(fetcher), day)
      await controller.load(day.date, mode)
      const html = renderToStaticMarkup(createElement(AgendaScreen, { controller }))
      for (const [status] of cases) {
        const classes = html.match(new RegExp(`data-appointment-status="${status}" class="([^"]+)"`))?.[1]
        expect(classes).toContain(appointmentAppearance(status).card)
      }
    }
  })
  it("overlapping cards side by side keep separate real status tokens", () => {
    const day = agendaBootstrap()
    const first = appointment({ status: "SCHEDULED" }), second = appointment({ id: "second", status: "CONFIRMED", customerName: "Second fixture" })
    second.entries[0].overlap = { authorizedBy: "Owner fixture", authorizedAt: "2026-11-01T10:00:00Z", reason: "Authorized fixture" }
    day.appointments.items = [first, second]
    const controller = new AgendaController(undefined, day)
    const html = renderToStaticMarkup(createElement(AgendaGrid, { day, state: controller.getSnapshot(), controller, now: Date.parse("2026-11-02T10:00Z") }))
    expect(html.match(/data-appointment-columns="2"/g)).toHaveLength(2)
    expect(html).toContain(appointmentAppearance("SCHEDULED").card)
    expect(html).toContain(appointmentAppearance("CONFIRMED").card)
    expect(html).toContain(styles.overlap)
    expect(html).toContain("Second fixture")
  })
  it("status styling keeps visible keyboard focus and accessible edit/remove actions", () => {
    const html = render(appointment({ status: "CONFIRMED" }), true)
    expect(html).toContain('aria-label="Editar serviço no agendamento"')
    expect(html).toContain('aria-label="Remover serviço do agendamento"')
    expect(html).toContain("focus-visible:ring-ring")
    expect(css).toContain("color: hsl(var(--card-foreground))")
    expect(css).toMatch(/\.card:focus-within\s*\{[^}]*var\(--ring\)/)
    expect(css).not.toMatch(/\.card:hover[^}]*--appointment-tone:/)
    expect(css).toContain(".badge, .badge:hover")
  })
})

// WCAG contrast for the actual badge colors on the current theme. Card titles
// retain card-foreground; no saturated low-contrast text is placed on the tint.
function luminance(hsl: number[]) {
  const [h, rawS, rawL] = hsl, s = rawS / 100, l = rawL / 100
  const a = s * Math.min(l, 1 - l)
  const rgb = [0, 8, 4].map(n => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) })
  return rgb.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
}
const theme = (name: string) => globalCss.match(new RegExp(`--${name}: ([0-9.]+) ([0-9.]+)% ([0-9.]+)%`))!.slice(1).map(Number)
const contrast = (a: number[], b: number[]) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
it.each([
  [[215, 70, 42], [0, 0, 100]], [[270, 55, 42], [0, 0, 100]], [[145, 65, 28], [0, 0, 100]],
  [theme("primary"), theme("primary-foreground")], [theme("destructive"), theme("destructive-foreground")], [theme("muted-foreground"), theme("background")],
])("badge has at least 4.5:1 contrast for %j", (tone, text) => { expect(contrast(tone, text)).toBeGreaterThanOrEqual(4.5) })
