import { pendingDestinations, pendingCardState } from "../pending-presentation";
import { PendingAppointmentCard } from "./pending-appointment";
import { GRID_LABEL_MINUTES, GRID_SELECTION_MINUTES, GRID_PX_PER_MINUTE, gridTop, gridHeight, gridClickInstant } from "../grid-geometry";
import { useEffect, useRef, type CSSProperties } from "react";
import type { Bootstrap, State } from "../types";
import type { AgendaController } from "../controller";
import { civil, currentEntry, daySlots, slotAvailable, selectionIssue } from "../helpers";
import { AppointmentCard, BlockCard } from "./appointment-card";
import { visibleAppointments } from "./agenda-list";
import styles from "./agenda.module.css";
import { currentTimePosition } from "../current-time";
import { appointmentLanes } from "../appointment-lanes";

export function AgendaGrid({
  day,
  state,
  controller,
  now,
}: {
  day: Bootstrap;
  state: State;
  controller: AgendaController;
  now: Date | number;
}) {
  const professionals = day.professionals.filter(
    (p) => !state.professionalId || p.id === state.professionalId,
  );
  const appointments = visibleAppointments(day, state);
  const destinations = pendingDestinations(day, state);
  const lanes = appointmentLanes(appointments, destinations.map(p => ({ ...p, id: `pending:${p.key}` })));
  const bounds = day.availability.flatMap((a) =>
    (a.segments?.length
      ? a.segments.flatMap((s) => s.windows)
      : a.windows
    ).flatMap((w) => [w.startMinute, w.endMinute]),
  );
  const occupiedBounds = [
    ...day.blocks,
    ...destinations,
    ...appointments.flatMap((a) => {
      const e = currentEntry(a);
      return e ? [e] : [];
    }),
  ].flatMap((e) => [
    civil(e.startsAt, day.timezone).minute,
    civil(e.endsAt, day.timezone).date === day.date
      ? civil(e.endsAt, day.timezone).minute
      : 1440,
  ]);
  const gridStart =
    Math.floor(Math.min(480, ...bounds, ...occupiedBounds) / GRID_LABEL_MINUTES) * GRID_LABEL_MINUTES;
  const gridEnd =
    Math.ceil(Math.max(1200, ...bounds, ...occupiedBounds) / GRID_LABEL_MINUTES) * GRID_LABEL_MINUTES;
  const slots = daySlots(day.date, day.timezone, gridStart, gridEnd);
  const selectionSlots = daySlots(day.date, day.timezone, gridStart, gridEnd, GRID_SELECTION_MINUTES);
  const rowHeight = GRID_LABEL_MINUTES * GRID_PX_PER_MINUTE;
  const viewport = useRef<HTMLDivElement>(null);
  const positionedDate = useRef<string | null>(null);
  const initialTop = Math.max(
    0,
    slots.findIndex((slot) => slot.minute >= 480) * rowHeight,
  );
  useEffect(() => {
    if (positionedDate.current !== day.date) { viewport.current?.scrollTo({ top: initialTop }); positionedDate.current = day.date }
  }, [day.date, initialTop]);
  if (!professionals.length)
    return (
      <p className="p-8 text-sm text-muted-foreground">
        Nenhum profissional ativo disponível neste filtro.
      </p>
    );
  const first = slots[0],
    start = first ? Date.parse(first.at) : 0;
  const top = (at: string) =>
    gridTop(Date.parse(at), start);
  const instant = typeof now === "number" ? now : now.getTime();
  const current = currentTimePosition(
    instant,
    day.timezone,
    day.date,
    gridStart,
    gridEnd,
  );
  // A fold contains duplicate civil labels; a gap contains no fabricated rows.
  // Match the actual row by instant, then position within its local 15 minutes.
  const currentSlot = slots.findIndex(
    (slot) => Date.parse(slot.at) <= instant && instant < Date.parse(slot.end),
  );
  const nowTop = gridTop(Math.floor(instant / 60000) * 60000, start);
  // Presentation only: shade elapsed real slots, including historical dates.
  // The current-day edge shares the marker's minute position (also in DST folds).
  const pastHeight = current.visible && currentSlot >= 0
    ? nowTop
    : Math.max(0, Math.min(slots.length * rowHeight, gridTop(instant, start)));
  return (
    <div
      ref={viewport}
      role="region"
      aria-label="Grade diária de 15 minutos"
      tabIndex={0}
      className={`${styles.scroll} ${styles.viewport} max-h-[72vh] max-w-full overflow-auto rounded-xl border border-border/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <div
        className={styles.columns}
        style={{ "--professionals": professionals.length, "--slot-height": `${rowHeight}px` } as CSSProperties}
      >
        <div className="sticky left-0 top-0 z-50 flex h-14 min-w-0 items-center border-b border-r border-border bg-card px-3 text-xs text-muted-foreground">
          Horário
        </div>
        {professionals.map((p) => (
          <h2
            key={p.id}
            className="sticky top-0 z-[45] flex h-14 min-w-0 items-center border-b border-r border-border bg-card px-3 text-sm font-semibold"
          >
            <span className="min-w-0 truncate" title={p.name}>{p.name}</span>
          </h2>
        ))}
        <div className={styles.timeline}>
          <div
            className="sticky left-0 z-30 border-r border-border bg-background"
            aria-label="Coluna fixa de horários"
          >
            {slots.map((slot, index) => (
              <div
                key={slot.at}
                className={`${styles.slot} px-2 pt-2 text-[11px] text-muted-foreground`}
              >
                <span
                  className={
                    current.visible &&
                    currentSlot >= 0 &&
                    Math.abs(index * rowHeight + 14 - nowTop) < 24
                      ? "invisible"
                      : undefined
                  }
                >
                  {slot.label}
                </span>
              </div>
            ))}
          </div>
          {professionals.map((pro) => (
            <div
              key={pro.id}
              data-professional-column
              className="relative min-w-0 border-r border-border/50"
            >
              {selectionSlots.map((slot, index) => {
                const available = slotAvailable(day, pro.id, slot);
                return (
                  <button
                    key={slot.at}
                    type="button"
                    data-slot-availability={available ? "available" : "unavailable"}
                    disabled={
                      !available ||
                      !day.permissions.create ||
                      controller.gridLocked()
                    }
                    aria-label={`${pro.name} · ${slot.label} · ${available ? "Disponível" : "Fechado ou ocupado"}`}
                    className={`${styles.slot} block w-full text-left text-xs focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${available ? "bg-background hover:bg-primary/10" : styles.closed}`}
                    style={{ height: GRID_SELECTION_MINUTES * GRID_PX_PER_MINUTE, borderTopColor: index % (GRID_LABEL_MINUTES / GRID_SELECTION_MINUTES) ? "transparent" : undefined }}
                    onClick={event => {
                      const column = event.currentTarget.parentElement!;
                      const at = event.detail === 0 ? Date.parse(slot.at) : gridClickInstant(event.clientY, column.getBoundingClientRect().top, start, Date.parse(slots.at(-1)!.end), day.appointments.items.filter(row => row.professionalId === pro.id && !["CANCELED", "NO_SHOW"].includes(row.status)).flatMap(row => row.entries.filter(e => e.releasedAt === null && civil(e.endsAt, day.timezone).date === day.date).map(e => Date.parse(e.endsAt))));
                      const selected = selectionSlots.find(candidate => Date.parse(candidate.at) === at);
                      // An exact historical end may not be on the five-minute lattice.
                      const local = civil(at, day.timezone);
                      const offset = (Date.parse(`${local.date}T${local.time}:00Z`) - at) / 60000;
                      if (selected ? slotAvailable(day, pro.id, selected) : !selectionIssue(day, pro.id, new Date(at), 1)) controller.openCreate(pro.id, local.date, local.time, String(offset));
                    }}
                  >
                    <span className="sr-only">
                      {available
                        ? "Disponível — validar seleção"
                        : "Fora da jornada ou ocupado"}
                    </span>
                  </button>
                );
              })}
              {pastHeight > 0 && <div aria-hidden="true" data-past-shading className={styles.past} style={{ height: pastHeight }} />}
              {appointments
                .filter(
                  (a) =>
                    a.professionalId === pro.id &&
                    !["CANCELED", "NO_SHOW"].includes(a.status),
                )
                .map((row) => {
                  const entry = currentEntry(row)!;
                  const lane = lanes.get(row.id) ?? { lane: 0, columns: 1 };
                  return (
                    <div
                      key={row.id}
                      data-appointment-lane={lane.lane}
                      data-appointment-columns={lane.columns}
                      className="absolute inset-x-1 z-10 overflow-hidden rounded-lg bg-background"
                      style={{
                        top: top(entry.startsAt),
                        height: gridHeight(Date.parse(entry.startsAt), Date.parse(entry.endsAt)),
                        left: `calc(${lane.lane * 100 / lane.columns}% + 4px)`,
                        right: "auto",
                        width: `calc(${100 / lane.columns}% - 8px)`,
                      }}
                    >
                      <AppointmentCard
                        pending={pendingCardState(state, controller, row.id)}
                        appointment={row}
                        timezone={day.timezone}
                        constrained
                        maxServices={Math.max(0, Math.floor((gridHeight(Date.parse(entry.startsAt), Date.parse(entry.endsAt)) - 64 - (entry.overlap ? 20 : 0)) / 30))}
                        canEdit={controller.canEditItems(row)}
                        onEditItem={(itemId, remove) => { void controller.editItem(row.id, itemId, remove) }}
                        onClick={() => {
                          void controller.openAppointment(row.id);
                        }}
                      />
                    </div>
                  );
                })}
              {destinations.filter(p => p.professionalId === pro.id).map(pending => {
                const lane = lanes.get(`pending:${pending.key}`) ?? { lane: 0, columns: 1 };
                return <div key={pending.key} data-pending-lane={lane.lane} className="absolute z-10 overflow-hidden rounded-lg bg-background" style={{ top: top(pending.startsAt), height: gridHeight(Date.parse(pending.startsAt), Date.parse(pending.endsAt)), left: `calc(${lane.lane * 100 / lane.columns}% + 4px)`, width: `calc(${100 / lane.columns}% - 8px)` }}><PendingAppointmentCard pending={pending} controller={controller} /></div>
              })}
              {day.blocks
                .filter((b) => b.professionalId === pro.id)
                .map((block) => (
                  <div
                    key={block.id}
                    className="absolute inset-x-1 z-10 overflow-auto rounded-lg bg-background"
                    style={{
                      top: top(block.startsAt),
                      height: gridHeight(Math.max(start, Date.parse(block.startsAt)), Math.min(Date.parse(block.endsAt), Date.parse(slots.at(-1)?.end ?? block.endsAt))),
                    }}
                  >
                    <BlockCard
                      block={block}
                      timezone={day.timezone}
                      onClick={() => controller.showBlock(block)}
                    />
                  </div>
                ))}
            </div>
          ))}
          {current.visible && currentSlot >= 0 && (
            <>
              <div aria-hidden="true" data-current-time-line className={styles.clockLine} style={{ top: nowTop }} />
              <div role="img" aria-label={`Horário atual: ${current.time}`} data-current-time-marker className={styles.clockLabel} style={{ top: nowTop }}>
                <div data-current-time-gutter className={styles.clockGutter}>
                  <span className={styles.clockBadge} style={{ transform: `translateY(${nowTop < 12 ? 0 : nowTop > slots.length * rowHeight - 12 ? -100 : -50}%)` }}>{current.time}</span>
                  <span aria-hidden="true" data-current-time-connector className={styles.clockConnector} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
