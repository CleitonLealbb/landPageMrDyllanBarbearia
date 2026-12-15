import type { Status } from "./types"
import { statusNames } from "./helpers"
import styles from "./components/appointment-status.module.css"

// Compile-time exhaustive for the actual AppointmentStatus contract.
const appearances = {
  SCHEDULED: styles.scheduled,
  CONFIRMED: styles.confirmed,
  IN_PROGRESS: styles.inProgress,
  COMPLETED: styles.completed,
  CANCELED: styles.canceled,
  NO_SHOW: styles.neutral,
} satisfies Record<Status, string>

export function appointmentAppearance(status: string) {
  const known = Object.hasOwn(appearances, status)
  return {
    card: `${styles.card} ${known ? appearances[status as Status] : styles.neutral}`,
    badge: styles.badge,
    overlap: styles.overlap,
    label: known ? statusNames[status as Status] : "Status indisponível",
  }
}
