"use client"

import Image from "next/image"
export const LogoMr = () => {
  return (
    <div className="flex h-15 w-15 items-center justify-center rounded-full">
      <Image width={48} height={40} unoptimized loading="eager"
        src="/Logo-branco-sem-fundo-AI.png"
        alt="Logo"
        className="h-10 w-12"
      />
    </div>
  )
}
