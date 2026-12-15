import type { bootstrap, readAppointment, listAppointments } from "@/lib/agenda/queries"
import type { previewAppointment } from "@/lib/agenda/preview"
import type { PreviewInput, BlockInput } from "@/lib/agenda/validation"
type Wire<T> = T extends Date ? string : T extends readonly (infer V)[] ? Wire<V>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T
export type Bootstrap = Wire<Awaited<ReturnType<typeof bootstrap>>["body"]>
export type Appointment = Wire<Awaited<ReturnType<typeof readAppointment>>["body"]>
export type Page = Wire<Awaited<ReturnType<typeof listAppointments>>["body"]>
export type Preview = Wire<Awaited<ReturnType<typeof previewAppointment>>["body"]>
export type Block = Bootstrap["blocks"][number]
export type Mode = "day" | "week" | "list"
export type Status = Appointment["status"]
export type Action = "confirm" | "start" | "cancel" | "no-show" | "checkout"
export type Draft = {
  professionalId: string; date: string; time: string; offset: string;
  customerKind: "WALK_IN" | "REGISTERED"; customerId: string; name: string; phone?: string; email?: string;
  items: PreviewInput["items"]; notes: string; reason: string; origin: "ADMIN" | "WALK_IN"
}
export type BlockDraft = { professionalId: string; date: string; time: string; offset: string; endDate: string; endTime: string; endOffset: string; blockReason: BlockInput["blockReason"]; reason: string }
export type PendingAppointment = {
  key: string; appointmentId?: string; kind: "create" | "edit" | "cancel" | "action";
  professionalId: string; date: string; startsAt: string; endsAt: string;
  uncertain?: boolean;
}
export type State = {
  initialLoading: boolean; contextLoading: boolean; backgroundRefreshing: boolean; backgroundError: string | null; pendingAppointments: PendingAppointment[];
  date: string; mode: Mode; professionalId: string; statusFilter: string;
  days: Bootstrap[]; loading: boolean; busy: boolean; error: string | null; httpStatus: number | null; notice: string | null; uncertain: boolean;
  panel: "create" | "edit" | "details" | "block" | "block-details" | null;
  detail: Appointment | null; block: Block | null; draft: Draft; blockDraft: BlockDraft;
  preview: Preview | null; previewing: boolean; customers: Bootstrap["customers"]; searching: boolean;
  cancellationFeedback?: { appointmentId: string; version: number; key: string } | null
  linkedSale: { id: string; status: string } | null
  selectedItemId?: string | null
  overlap?: import("@/lib/agenda/overlap").OverlapInfo | null
  overlapIntent?: { token: string } | null
  overlapConfirmation?: boolean
  confirmingAppointment?: boolean
}
