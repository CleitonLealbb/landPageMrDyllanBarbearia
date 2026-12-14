import Link from "next/link"
import { redirect } from "next/navigation"
import { getSession } from "@/lib/auth/session"
import { canAccess } from "@/lib/permissions"
import { CashbackSettings } from "@/features/benefits/components/policy-settings"
export default async function BenefitsSettingsPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canAccess(session.tenantRole, "benefits:configure")) redirect("/dashboard")
  return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6"><Link href="/dashboard/configuracoes" className="text-sm text-primary underline">Configurações</Link><h1 className="text-2xl font-bold">Configurações de benefícios</h1><CashbackSettings /></main>
}
