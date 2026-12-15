import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { CalendarManager } from "@/features/agenda/calendars/calendar-manager";
export default async function AgendaScheduleSettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (
    session.globalRole !== null ||
    session.tenantRole !== "BARBERSHOP_OWNER" ||
    !session.barbershopId
  )
    redirect("/dashboard");
  return (
    <main className="mx-auto w-full min-w-0 max-w-[1480px] space-y-5 p-4 sm:p-6 lg:p-8">
      <Link
        className="text-xs text-muted-foreground hover:text-primary"
        href="/dashboard/configuracoes"
      >
        Configurações
      </Link>
      <CalendarManager />
    </main>
  );
}
