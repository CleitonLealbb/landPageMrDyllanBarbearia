import { Button } from "@/components/ui/button";
import { Field, Choice } from "@/features/checkout/components/fields";
import { brazilStates, stateUF } from "@/lib/brazil-states";
import { operationalTimezones } from "@/lib/operational-timezones";
import {
  friendlyTimezone,
  type Selection,
  type Impact,
} from "./location-selection";
export function LocationFields({
  selection,
  disabled,
  busy,
  onChange,
}: {
  selection: Selection;
  disabled: boolean;
  busy: boolean;
  onChange: (value: Partial<Selection>) => void;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <legend className="sr-only">Localização da barbearia</legend>
      <Field
        label="Endereço"
        required
        maxLength={500}
        value={selection.address}
        onChange={(event) => onChange({ address: event.target.value })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Cidade"
          required
          minLength={2}
          maxLength={100}
          value={selection.city}
          onChange={(event) => onChange({ city: event.target.value })}
        />
        <Choice
          label="Estado"
          required
          value={selection.region}
          onChange={(event) => onChange({ region: event.target.value })}
        >
          <option value="">Selecione o estado</option>
          {brazilStates.map(([uf, name]) => (
            <option key={uf} value={uf}>
              {name}
            </option>
          ))}
        </Choice>
      </div>
      <Field label="País" value="Brasil" readOnly />
      <Choice label="Horário utilizado pela barbearia" required value={selection.operationalTimezone} onChange={event => onChange({ operationalTimezone: event.target.value })}>
        <option value="">Escolha o horário de funcionamento</option>
        {operationalTimezones.map(zone => <option key={zone} value={zone}>Horário de {friendlyTimezone(zone)}</option>)}
      </Choice>
      <p className="text-xs text-muted-foreground">
        A localização sugere um fuso. Escolha o horário que a barbearia realmente utiliza.
        Novas consultas não alteram essa escolha. O endereço completo permanece apenas no cadastro.
      </p>
      <Button type="submit" disabled={disabled}>
        {busy ? "Processando…" : "Confirmar localização"}
      </Button>
    </fieldset>
  );
}
export function RecognizedLocation({
  location,
  operationalTimezone,
}: {
  location: Impact["location"];
  operationalTimezone?: string;
}) {
  return (
    <div role="status" className="space-y-1 rounded-lg bg-muted p-3 text-sm">
      <p>
        Localização: {location.city} — {stateUF(location.region)}
      </p>
      <p className="text-muted-foreground">
        Fuso sugerido pela localização: {friendlyTimezone(location.timezone)}
      </p>
      {operationalTimezone && <p>Horário utilizado pela barbearia: {friendlyTimezone(operationalTimezone)}</p>}
    </div>
  );
}
