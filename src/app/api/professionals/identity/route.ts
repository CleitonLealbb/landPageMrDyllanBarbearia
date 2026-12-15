import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { professionalOwner, professionalErrorResponse } from "@/lib/professionals/http"
import { professionalIdentity } from "@/lib/professionals/management"

// Read-only POST: keeps the submitted email out of URL/access logs.
export async function POST(request: Request) {
  try {
    const { session } = await professionalOwner()
    const body: unknown = await request.json()
    const email = body && typeof body === "object" && "email" in body ? body.email : undefined
    return NextResponse.json(await professionalIdentity(prisma, session, email), { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) { return professionalErrorResponse(error) }
}
