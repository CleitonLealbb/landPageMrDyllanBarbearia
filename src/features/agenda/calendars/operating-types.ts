import type { CalendarDetail, CalendarInput, CalendarList } from "./types"
export type HoursTab = "general" | "professionals" | "exceptions" | "history"
export type CalendarRow = CalendarList["items"][number]
export type HoursState = {
  data: CalendarList | null; records: CalendarRow[]; tab: HoursTab; professionalId: string | null;
  editor: CalendarInput | null; savedDraftId: string | null; dirty: boolean;
  loading: boolean; busy: boolean; uncertain: boolean; error: string | null; status: number | null; notice: string | null;
  approval: CalendarDetail | null; reasonOpen: boolean; publicationReason: string; acknowledge: boolean;
  discardOpen: boolean; historySwitch: CalendarDetail | null; candidates: CalendarRow[];
  historyDetail: CalendarDetail | null; historyPage: number;
  inheritance: { professionalId: string; professionalName: string; expectedRevision: number; general: CalendarRow; requestedAt: string; reason: string } | null;
  inheritanceConflict: string | null; highlightedCalendarId: string | null
}
export const HOURS_CHANGED = "agenda:hours-published"
