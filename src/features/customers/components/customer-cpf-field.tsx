import { useEffect, useRef } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { formatCpfInput, keepCpf, replaceCpf, removeCpf, typedCpf, safeStoredCpf, type CpfDraft } from "../cpf"

export function CustomerCpfField({ draft, onChange, editing, currentCpf, error }: {
  draft: CpfDraft; onChange: (change: CpfDraft) => void; editing: boolean; currentCpf?: string | null; error?: string
}) {
  const changeButton = useRef<HTMLButtonElement>(null), previous = useRef(draft.cpfAction)
  useEffect(() => {
    if (previous.current !== "KEEP" && draft.cpfAction === "KEEP") changeButton.current?.focus({ preventScroll: true })
    previous.current = draft.cpfAction
  }, [draft.cpfAction])
  const stored = safeStoredCpf(currentCpf), showInput = !editing || draft.cpfAction === "REPLACE"
  return <div className="min-w-0 space-y-1.5">
    <Label htmlFor={showInput ? "customer-cpf" : undefined}>CPF (opcional)</Label>
    {showInput ? <>
      <Input id="customer-cpf" type="text" inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={formatCpfInput(draft.cpf ?? "")} autoFocus={editing} aria-invalid={Boolean(error)} aria-describedby={error ? "customer-cpf-error customer-cpf-hint" : "customer-cpf-hint"} onChange={e => onChange(typedCpf(e.target.value, editing))} />
      {editing && <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" onClick={() => onChange(keepCpf())}>Cancelar substituição</Button>}
    </> : <div className="space-y-1.5">
      <p className="flex min-h-9 items-center rounded-md border border-input bg-background px-3 text-sm" aria-label="CPF atual">{draft.cpfAction === "REMOVE" ? "CPF será removido ao salvar" : stored ?? "Não informado"}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {draft.cpfAction === "REMOVE" ? <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" onClick={() => onChange(keepCpf())}>Cancelar remoção</Button> : <>
          <Button ref={changeButton} type="button" variant="link" size="sm" className="h-auto px-0 py-1" onClick={() => onChange(replaceCpf())}>{stored ? "Alterar CPF" : "Informar CPF"}</Button>
          {stored && <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1 text-muted-foreground" onClick={() => onChange(removeCpf())}>Remover CPF salvo</Button>}
        </>}
      </div>
    </div>}
    {error && <p id="customer-cpf-error" role="alert" className="text-xs text-destructive">{error}</p>}
    <p id="customer-cpf-hint" className="text-xs text-muted-foreground">{editing ? "O documento salvo permanece mascarado. Substitua somente com o CPF completo informado pelo cliente." : "Digite os 11 números. A máscara é aplicada automaticamente."}</p>
  </div>
}
