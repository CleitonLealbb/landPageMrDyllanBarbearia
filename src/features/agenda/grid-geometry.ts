// One real-time scale for appointments, blocks, hit testing and the clock.
export const GRID_LABEL_MINUTES = 15
export const GRID_SELECTION_MINUTES = 5
export const GRID_PX_PER_MINUTE = 48 / GRID_LABEL_MINUTES
// Cover the visual edge/padding beyond a card, but less than a whole five-minute
// cell (16px). The old 6px zone ended before ordinary rounding flipped forward
// at 8px, so it could never rescue clicks that were rounding to the next start.
export const GRID_END_SNAP_PX = 12
export const gridTop = (instant: number, start: number) => Math.max(0, Number(((instant - start) / 60000 * GRID_PX_PER_MINUTE).toFixed(6)))
export const gridHeight = (start: number, end: number) => gridTop(end, start)

// clientY and the scrolling column's viewport top share the same coordinate
// space. Horizontal scrolling has no effect; no scroll offset is applied twice.
export function gridClickInstant(clientY: number, columnTop: number, start: number, end: number, appointmentEnds: readonly number[] = []) {
  const y = Math.max(0, clientY - columnTop)
  const minute = y / GRID_PX_PER_MINUTE
  const exact = start + minute * 60000
  const nearbyEnd = appointmentEnds.filter(at => at >= start && at < end && exact >= at && gridHeight(at, exact) <= GRID_END_SNAP_PX).sort((a, b) => b - a)[0]
  if (nearbyEnd !== undefined) return nearbyEnd
  let snapped = start + Math.round(minute / GRID_SELECTION_MINUTES) * GRID_SELECTION_MINUTES * 60000
  // Do not turn a click before the end into an apparently adjacent start.
  if (appointmentEnds.some(at => at > exact && at === snapped)) snapped = start + Math.floor(minute / GRID_SELECTION_MINUTES) * GRID_SELECTION_MINUTES * 60000
  return Math.max(start, Math.min(end - GRID_SELECTION_MINUTES * 60000, snapped))
}
