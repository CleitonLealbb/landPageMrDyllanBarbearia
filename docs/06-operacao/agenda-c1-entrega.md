# Entrega Agenda C.1 — configuração de horários

Branch de implementação: feat/agenda-operacional. Base: f7e3fb9.
Nenhum acesso a banco ou aplicação de migration na implementação.

## Estrutura incremental

Migration: `20261103120000_agenda_calendar_publication`.

- Zero tabelas, colunas, enums, FKs ou triggers novos.
- Duas funções novas: agenda_calendar_content, agenda_calendar_audit_actor.
- Três funções substituídas com assinaturas preservadas: agenda_guard_calendar,
  agenda_guard_calendar_child, agenda_deferred_calendar.
- Dois índices únicos substituídos: ScheduleCalendar_current_shop e
  ScheduleCalendar_current_professional dão lugar a
  ScheduleCalendar_published_open_shop e ScheduleCalendar_published_open_professional.
- Um CHECK substituído: ScheduleCalendar_revision_check.
- Uma exclusão GiST substituída: ScheduleCalendar_no_revision_overlap dá lugar
  a ScheduleCalendar_published_no_overlap. Intervalos continuam [).
- Incluindo seu índice GiST implícito, são três índices físicos substituídos;
  o SQL contém dois CREATE UNIQUE INDEX explícitos e um ADD EXCLUDE.
- Uma validação prévia DO, após lock de escrita nas quatro tabelas de calendário.
- BEGIN/COMMIT explícitos; sem backfill, DELETE, TRUNCATE ou CASCADE.
- Filhos e cabeçalhos históricos preservados; apenas publicação de draft e
  encerramento único de uma publicação aberta admitem UPDATE específico.
- Não se reprogramam publicações delimitadas. Nova vigência pode começar depois
  de histórico já encerrado sem alterar esse histórico.
- Origem de revisão e autoria são comprovadas por auditoria transacional,
  incluindo imagem tipada, conteúdo integral, versão e marcador estampado pelo banco.
- O conteúdo é selado pelo evento de auditoria, evitando anexação posterior
  mesmo depois de SET CONSTRAINTS IMMEDIATE.

Hashes brutos das 17 migrations anteriores e do schema conferidos contra o
início desta entrega. A regressão permanente contém também manifesto normalizado
para checkout LF/CRLF. Nenhuma migration anterior é editada.

## Arquivos originais da Subfase C (27)

Todos preservados; arquivos compartilhados abaixo receberam apenas a evolução C.1.
Os demais mantêm o hash do início da implementação.

```text
docs/05-api/agenda.md
src/app/dashboard/page.tsx
src/components/views/agenda-views.tsx
src/features/checkout/components/checkout-screen.tsx
src/lib/agenda/factory.ts
src/lib/agenda/production.ts
src/lib/agenda/validation.ts
src/app/api/agenda/appointments/preview/route.ts
src/features/agenda/components/agenda-grid.tsx
src/features/agenda/components/agenda-list.tsx
src/features/agenda/components/agenda-screen.tsx
src/features/agenda/components/agenda.module.css
src/features/agenda/components/appointment-card.tsx
src/features/agenda/components/appointment-form.tsx
src/features/agenda/components/block-form.tsx
src/features/agenda/components/details.tsx
src/features/agenda/components/feedback.tsx
src/features/agenda/components/toolbar.tsx
src/features/agenda/controller.ts
src/features/agenda/helpers.ts
src/features/agenda/http.ts
src/features/agenda/types.ts
src/lib/agenda/preview.ts
tests/routes/agenda-preview.test.ts
tests/setup/agenda-interface.ts
tests/unit/agenda-interface.test.ts
tests/unit/agenda-preview.test.ts
```

## Arquivos existentes que receberam alterações C.1

```text
src/features/agenda/components/agenda-grid.tsx
src/features/agenda/components/agenda-list.tsx
src/features/agenda/components/agenda-screen.tsx
src/features/agenda/controller.ts
src/features/agenda/helpers.ts
src/features/agenda/http.ts
tests/setup/agenda-interface.ts
tests/unit/agenda-interface.test.ts
docs/05-api/agenda.md
src/features/settings/components/settings-view.tsx
src/features/settings/settings-cards.ts
src/lib/agenda/availability.ts
src/lib/agenda/authorization.ts
src/lib/agenda/http.ts
src/lib/agenda/client.ts
src/lib/agenda/factory.ts
src/lib/agenda/production.ts
src/lib/agenda/queries.ts
tests/setup/prisma-mock.ts
tests/unit/agenda-barber-migration.test.ts
tests/unit/settings-cards.test.ts
```

## Arquivos novos da C.1

```text
prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql
src/app/api/agenda/calendars/[id]/publish/route.ts
src/app/api/agenda/calendars/[id]/route.ts
src/app/api/agenda/calendars/route.ts
src/app/dashboard/configuracoes/horarios-agenda/page.tsx
src/features/agenda/calendars/calendar-manager.tsx
src/features/agenda/calendars/exceptions-editor.tsx
src/features/agenda/calendars/types.ts
src/features/agenda/calendars/week-editor.tsx
src/lib/agenda/calendar-validation.ts
src/lib/agenda/calendars.ts
tests/fixtures/agenda-migrations-before-c1.json
tests/integration/agenda-calendars-postgres.test.ts
tests/routes/agenda-calendars.test.ts
tests/unit/agenda-calendar-migration.test.ts
tests/unit/agenda-calendar-ui.test.ts
tests/unit/agenda-calendars.test.ts
docs/06-operacao/agenda-c1-entrega.md
```

## Validação e limites

- Suíte final: 1.661 testes passaram, 39 opt-in ignorados (18 novos da C.1).
- C.1 acrescenta 70 testes locais; a seleção Agenda/Checkout passou em 334 testes.
- Prisma format/validate/generate, suíte local, TypeScript, build webpack,
  lint dos arquivos envolvidos e git diff --check.
- PostgreSQL real e revisão visual autenticada permanecem pendentes.
- Os 18 cenários PostgreSQL novos são opt-in; a suíte padrão não os executa.
- Alertas de publicação conferem até 200 atendimentos futuros. Conferência
  parcial é declarada e exige confirmação operacional explícita.
- Calendário profissional restringe o geral; não amplia dia geral fechado.
- Editar cria nova revisão agregada; PATCH/DELETE administrativos não existem.
- URLs visuais: /dashboard?view=agenda e
  /dashboard/configuracoes/horarios-agenda.

## Comando PostgreSQL futuro — não executado

Executar somente em PowerShell com URL temporária autorizada já disponível.
Requer a C.1 aplicada sob autorização separada. O teste NÃO aplica migration,
NÃO executa DDL e aborta se a migration ativa/checksum não corresponder.

Cenários comuns fazem ROLLBACK. A disputa real entre dois clientes persiste um
tenant exclusivo AGENDA_C1_RUNTIME_TEST; seus registros devem ser descartados
junto com a branch Neon. Não há limpeza por bypass de triggers.
Nenhuma URL, senha, credencial ou dado clonado é exibido pelo comando.

```powershell
Set-Location 'C:\projetos\landPageMrDyllanBarbearia'
$agendaC1Uri = $null
if (-not $env:DATABASE_URL -or -not [Uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$agendaC1Uri) -or $agendaC1Uri.Scheme -notin @('postgres','postgresql') -or $agendaC1Uri.Host -cne 'ep-crimson-frost-acs98hkz.sa-east-1.aws.neon.tech' -or $agendaC1Uri.Port -notin @(-1,5432)) { throw 'Banco temporário não autorizado.' }
$agendaC1PreviousUrl = $env:AGENDA_C1_POSTGRES_URL
$agendaC1PreviousConfirm = $env:AGENDA_C1_POSTGRES_CONFIRM
try {
  $env:AGENDA_C1_POSTGRES_URL = $env:DATABASE_URL
  $env:AGENDA_C1_POSTGRES_CONFIRM = 'DISPOSABLE_NEON'
  & .\node_modules\.bin\vitest.cmd run tests/integration/agenda-calendars-postgres.test.ts
  if ($LASTEXITCODE -ne 0) { throw 'Validação PostgreSQL C.1 falhou.' }
} finally {
  if ($null -eq $agendaC1PreviousUrl) { Remove-Item Env:AGENDA_C1_POSTGRES_URL -ErrorAction SilentlyContinue } else { $env:AGENDA_C1_POSTGRES_URL = $agendaC1PreviousUrl }
  if ($null -eq $agendaC1PreviousConfirm) { Remove-Item Env:AGENDA_C1_POSTGRES_CONFIRM -ErrorAction SilentlyContinue } else { $env:AGENDA_C1_POSTGRES_CONFIRM = $agendaC1PreviousConfirm }
}
```
