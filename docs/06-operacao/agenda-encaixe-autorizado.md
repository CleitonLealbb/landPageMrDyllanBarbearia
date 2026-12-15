# Encaixe com sobreposição autorizada

Implementação local; migration não aplicada e testes PostgreSQL não executados nesta entrega.

## Contrato operacional

Somente `BARBERSHOP_OWNER` pode autorizar inicialmente. `WALK_IN` continua sendo canal de origem e não concede autorização de sobreposição. Assistente e barbeiro continuam sem override, inclusive em chamadas forjadas diretamente à API.

O preview normal continua respondendo 409 em conflito. Quando o conflito é entre atendimentos, a resposta inclui `code: AGENDA_OVERLAP` e um DTO limitado: intervalos, cliente conforme o escopo autorizado, profissional, minutos sobrepostos, versões e token de conferência. Não inclui contatos, observações nem o JSON de auditoria. Conflitos com bloqueios ou jornada indisponível não são elegíveis.

A confirmação envia `allowOverlap: true`, `overlapReason` e `overlapToken`, além da chave idempotente e dos campos de criação/edição existentes. O JSON persistido nunca é aceito do frontend. O servidor reconfere o papel atual, jornada publicada, intervalos, bloqueios, snapshots, conflitos e versões. Na edição, exclui somente a ocupação do próprio atendimento e mantém `expectedVersion` obrigatório. Uma alteração dos conflitos exige novo preview, sem retry automático de 409/23P01.

A autorização registra versão do formato, ator real, instante da autorização, motivo, intervalo proposto, versão do atendimento autorizado e cada conflito com IDs, intervalos, minutos sobrepostos e versões de Appointment/ScheduleEntry. O evento de auditoria existente inclui a imagem completa da ocupação na mesma transação. A autorização não muda em liberações posteriores; editar cria outra ocupação e exige nova autorização quando houver conflito.

O limite é de **dois atendimentos simultâneos**, não de dois conflitos no intervalo inteiro. Um atendimento longo pode cruzar vários atendimentos consecutivos desde que nenhum instante reúna três. Bloqueios nunca entram nessa exceção.

## Banco e concorrência

Migration única: `20261112120000_agenda_authorized_overlap`.

- Uma coluna opcional JSONB: `ScheduleEntry.overlapAuthorization`, sem backfill.
- Um CHECK de objeto JSON.
- Substituição transacional de `ScheduleEntry_no_overlap`, mantendo GiST em ocupações comuns e intervalos `[startAt,endAt)`.
- Uma função nova `agenda_guard_overlap()` e um trigger novo `ScheduleEntry_overlap_guard` (BEFORE INSERT/UPDATE).
- Nenhuma tabela, enum ou FK nova. Os guards originais e a auditoria diferida continuam ativos.

A GiST simétrica não consegue distinguir a intenção autorizada de uma ocupação comum. Por isso os encaixes saem apenas de seu predicado, mas o guard complementar verifica **todas** as ocupações: comum/comum, comum/encaixe, encaixe/comum, encaixe/encaixe e bloqueios em ambas as direções. Excluir encaixes da GiST sem esse guard seria inseguro.

Todo INSERT de ScheduleEntry passa a exigir **Serializable também no banco**. Os serviços operacionais já usam esse isolamento. Consumidores SQL diretos que usavam Read Committed/Repeatable Read precisam ajustar suas transações; não basta apenas adquirir um lock, pois um snapshot antigo poderia ignorar um encaixe recém-inserido. A função serializa pelo Professional do tenant, verifica o proprietário atual, valida os conflitos completos e impede alteração da autorização. Os serviços mantêm os locks ordenados por profissional e o retry limitado existente para 40001/40P01. Não há retry em trigger nem retry de conflito funcional 23P01.

DDL é protegido pelo lock de tabela e BEGIN/COMMIT; falha reverte a substituição da constraint. Todas as migrations anteriores permanecem byte a byte intactas.

## Interface

O conflito oferece escolher outro horário e atualizar agenda. Somente proprietário elegível vê “Criar encaixe mesmo assim”. A confirmação apresenta os intervalos, simultaneidade e motivo obrigatório. A confirmação refaz o preview e só apresenta sucesso após a escrita definitiva. Uma falha mantém os cards anteriores. Incerteza de rede preserva a mesma intenção/chave para replay.

Cards autorizados mostram “Encaixe” e tooltip. Dia e Semana usam particionamento de intervalos por profissional para colocar cards simultâneos em faixas laterais. Lista mantém todos os cards em sequência. Autor e motivo aparecem nos detalhes conforme a permissão; barbeiro não recebe o motivo interno. Mensagens antigas de sucesso são limpas ao iniciar nova tentativa e não são renderizadas junto de um erro.

## Validação PostgreSQL futura (não executada)

`tests/integration/agenda-overlap-postgres.test.ts` é desativado por padrão. Exige URL temporária explícita, host exato e confirmação separada. Não executa migration, DDL, seed nem altera `_prisma_migrations`. Exige que a nova migration já tenha sido aplicada sob autorização independente e verifica seu checksum ativo.

Os cenários comuns usam Serializable e rollback integral, com savepoints para violações esperadas e `SET CONSTRAINTS ALL IMMEDIATE` para efetivamente conferir auditoria diferida. O cenário concorrente usa dois clientes reais e retém somente as fixtures de um tenant exclusivo `AGENDA_OVERLAP_TEST_<UUID>`; o inventário de IDs é exibido no finally. Não há limpeza contornando guards. Descartar a branch ao final. O teste não valida interface nem notificações.

No PowerShell autorizado, somente após autorização futura para o teste real:

```powershell
if (-not $env:DATABASE_URL) { throw 'DATABASE_URL temporária ausente' }
try { $agendaOverlapHost = ([Uri]$env:DATABASE_URL).DnsSafeHost } catch { throw 'DATABASE_URL inválida' }
if ($agendaOverlapHost -cne 'ep-blue-wildflower-ac2glkfr.sa-east-1.aws.neon.tech') { throw 'Host não autorizado' }
$env:AGENDA_OVERLAP_POSTGRES_URL = $env:DATABASE_URL
$env:AGENDA_OVERLAP_POSTGRES_CONFIRM = 'DISPOSABLE_NEON'
try {
  npx.cmd vitest run tests/integration/agenda-overlap-postgres.test.ts --maxWorkers=1 --pool=forks
  if ($LASTEXITCODE -ne 0) { throw 'Validação PostgreSQL falhou' }
} finally {
  Remove-Item Env:AGENDA_OVERLAP_POSTGRES_URL -ErrorAction SilentlyContinue
  Remove-Item Env:AGENDA_OVERLAP_POSTGRES_CONFIRM -ErrorAction SilentlyContinue
}
```

Não executar esse comando em outra branch/host nem apontar o servidor para a nova versão antes de validar/aplicar a migration com autorização. Antes de produção, validar no PostgreSQL real os guards, auditoria diferida, concorrência bidirecional e máximo simultâneo. Testes unitários/estruturais não substituem essa evidência.

## Arquivos desta entrega

Arquivos editados/acrescentados nesta tarefa, preservando o restante do worktree já existente:

```
prisma/schema.prisma
prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql
src/app/api/agenda/appointments/preview/route.ts
src/lib/agenda/overlap.ts
src/lib/agenda/overlap-availability.ts
src/lib/agenda/appointments.ts
src/lib/agenda/authorization.ts
src/lib/agenda/availability.ts
src/lib/agenda/errors.ts
src/lib/agenda/http.ts
src/lib/agenda/presentation.ts
src/lib/agenda/preview.ts
src/lib/agenda/validation.ts
src/features/agenda/appointment-lanes.ts
src/features/agenda/controller.ts
src/features/agenda/http.ts
src/features/agenda/overlap-contract.ts
src/features/agenda/types.ts
src/features/agenda/components/agenda-grid.tsx
src/features/agenda/components/appointment-card.tsx
src/features/agenda/components/appointment-form.tsx
src/features/agenda/components/details.tsx
src/features/agenda/components/feedback.tsx
src/features/agenda/components/overlap-confirmation.tsx
tests/setup/agenda.ts
tests/unit/agenda-barber-migration.test.ts
tests/unit/agenda-grid-presentation.test.ts
tests/unit/agenda-interface.test.ts
tests/unit/agenda-overlap-interface.test.ts
tests/unit/agenda-overlap-migration.test.ts
tests/unit/agenda-overlap.test.ts
tests/unit/agenda-schema.test.ts
tests/routes/agenda-overlap.test.ts
tests/integration/agenda-overlap-postgres.test.ts
docs/06-operacao/agenda-encaixe-autorizado.md
```
