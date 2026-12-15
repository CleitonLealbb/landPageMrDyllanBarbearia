"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { notifyHoursChanged } from "@/features/agenda/calendars/operating-controller";
import { operationalTimezoneName } from "@/lib/operational-timezones";
import { LocationFields, RecognizedLocation } from "./location-fields";
import {
  selectionFrom,
  brazilSelection,
  friendlyTimezone,
  afterLocationLookup,
  type Profile,
  type Impact,
  type Selection,
} from "./location-selection";
type Intent = {
  key: string;
  payload: Selection & { expectedImpact: string; acknowledge: true };
};
async function fetchProfile(): Promise<Profile> {
  const response = await fetch("/api/company/location", { cache: "no-store" }),
    data = await response.json();
  if (!response.ok)
    throw new Error(data.message ?? "Não foi possível carregar o perfil.");
  return data;
}
export function CompanyProfile() {
  const [profile, setProfile] = useState<Profile | null>(null),
    [selection, setSelection] = useState<Selection>({
      city: "",
      region: "",
      country: "BR",
      address: "",
      operationalTimezone: "",
    });
  const [impact, setImpact] = useState<Impact | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false),
    intent = useRef<Intent | null>(null),
    working = useRef(false);
  const [recognized, setRecognized] = useState<Impact["location"] | null>(null);
  async function load(fill = true) {
    const row = await fetchProfile();
    setProfile(row);
    if (fill) setSelection(selectionFrom(row));
  }
  useEffect(() => {
    let active = true;
    void fetchProfile()
      .then((row) => {
        if (active) {
          setProfile(row);
          setSelection(selectionFrom(row));
        }
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error
              ? err.message
              : "Não foi possível carregar o perfil.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!uncertain) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uncertain]);
  function edit(change: Partial<Selection>) {
    if (!working.current && !uncertain) {
      setSelection((previous) => ({ ...previous, ...change }));
      setImpact(null);
      setRecognized(null);
      intent.current = null;
      setNotice(null);
    }
  }
  async function preview() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const selected = brazilSelection(selection);
      const response = await fetch("/api/company/location/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(selected),
        }),
        data = await response.json();
      if (!response.ok)
        throw new Error(
          data.message ?? "Não foi possível conferir a localização.",
        );
      const result: Impact = data;
      setImpact(result);
      setRecognized(result.location);
      intent.current = null;
      await afterLocationLookup(
        result,
        (next) => persist(next, selected),
        (next) => setImpact(next),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível conferir a localização.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function confirm() {
    if (working.current || !impact || impact.blocked) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      await persist(impact, brazilSelection(selection));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function persist(selectedImpact: Impact, selected: Selection) {
    intent.current ??= {
      key: crypto.randomUUID(),
      payload: {
        ...selected,
        expectedImpact: selectedImpact.expectedImpact,
        acknowledge: true,
      },
    };
    try {
      const response = await fetch("/api/company/location", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": intent.current.key,
        },
        body: JSON.stringify(intent.current.payload),
      });
      const data = await response.json();
      if (response.status >= 500)
        throw new Error(
          data.message ??
            "Não foi possível confirmar a gravação. Repita a mesma operação com segurança.",
        );
      if (!response.ok) {
        intent.current = null;
        setUncertain(false);
        setImpact(null);
        if (response.status === 409) {
          try {
            await load(false);
          } catch {
            /* Keep the specific conflict message if refresh also fails. */
          }
        }
        throw new Error(
          data.message ?? "Não foi possível salvar a localização.",
        );
      }
      intent.current = null;
      setUncertain(false);
      setImpact(null);
      setNotice(data.message);
      notifyHoursChanged();
      try {
        await load();
      } catch {
        setError(
          "A localização foi salva. Atualize a página para recarregar os dados.",
        );
      }
    } catch (err) {
      if (intent.current) setUncertain(true);
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível confirmar a gravação. Repita a mesma operação.",
      );
    }
  }
  return (
    <section className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6">
      <header className="flex items-start gap-3">
        <SidebarTrigger />
        <div>
          <h1 className="text-2xl font-semibold">Perfil da Empresa</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Localização e horários da barbearia.
          </p>
        </div>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          {notice}
        </p>
      )}
      {!profile && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            void load().catch((err) => setError(err.message));
          }}
        >
          Carregar / tentar novamente
        </Button>
      )}
      {profile && (
        <form
          className="space-y-5 rounded-xl border border-border bg-card p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void preview();
          }}
        >
          <h2 className="font-semibold">{profile.name}</h2>
          <p className="text-xs text-muted-foreground">
            {profile.operationalTimezoneConfirmed ? `Horários conforme o funcionamento da barbearia — ${operationalTimezoneName(profile.timezone)}` : "Confirme o horário utilizado pela barbearia."}
          </p>
          <LocationFields
            selection={selection}
            disabled={busy || uncertain}
            busy={busy}
            onChange={edit}
          />
        </form>
      )}
      {recognized && <RecognizedLocation location={recognized} operationalTimezone={selection.operationalTimezone} />}
      {uncertain && impact && !impact.requiresConfirmation && (
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => {
            void confirm();
          }}
        >
          Repetir a mesma operação
        </Button>
      )}
      <Dialog
        open={!!impact?.requiresConfirmation}
        onOpenChange={(open) => {
          if (!open && !busy && !uncertain) setImpact(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar localização da barbearia</DialogTitle>
            <DialogDescription>
              Confira o impacto antes de salvar. Nenhum horário histórico será
              reinterpretado.
            </DialogDescription>
          </DialogHeader>
          {impact && (
            <div className="space-y-3 text-sm">
              <RecognizedLocation location={impact.location} operationalTimezone={impact.operationalTimezone} />
              <p>
                {impact.changesTimezone
                  ? `Mudança de fuso: ${friendlyTimezone(impact.previousTimezone)} → ${friendlyTimezone(impact.operationalTimezone)}`
                  : "O fuso permanece o mesmo."}
              </p>
              <p>
                {impact.futureAppointments} atendimentos e {impact.futureBlocks} bloqueios ativos ou futuros identificados.{" "}
                {impact.calendarsToRepublish} calendários a republicar se a mudança estiver liberada.
              </p>
              <p className="text-muted-foreground">{impact.message}</p>
              {impact.examples.length > 0 && (
                <ul
                  aria-label="Exemplos de atendimentos preservados"
                  className="space-y-1 rounded-lg bg-muted p-3 text-xs"
                >
                  {impact.examples.map((example, index) => (
                    <li key={index}>
                      Hora registrada: {example.original} → hora na nova grade:{" "}
                      {example.after}
                    </li>
                  ))}
                </ul>
              )}
              {impact.blocked && <div role="alert" className="space-y-2 text-destructive"><p>A mudança foi bloqueada para preservar os horários existentes.</p><ul>{impact.blockers.map(blocker => <li key={blocker.category}>{blocker.label}: {blocker.count}</li>)}</ul></div>}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={busy || uncertain}
              onClick={() => setImpact(null)}
            >
              Revisar
            </Button>
            <Button
              disabled={busy || !!impact?.blocked}
              onClick={() => {
                void confirm();
              }}
            >
              {busy
                ? "Salvando…"
                : uncertain
                  ? "Repetir a mesma operação"
                  : "Confirmar e salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
