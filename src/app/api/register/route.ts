import { NextResponse } from "next/server"

export async function POST(request: Request) {
  void request // Public administrative registration remains disabled for every payload.
  return NextResponse.json(
    { message: "Cadastro administrativo indisponivel." },
    { status: 403 }
  )
}
