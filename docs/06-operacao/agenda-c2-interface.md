# Agenda C.2 — horários de funcionamento e novo atendimento

Base: `feat/agenda-operacional`, HEAD `f7e3fb9`.

## Entrega de interface

Rota: `/dashboard/configuracoes/horarios-agenda`. Mantém a navegação real de
Configurações e o bloqueio de proprietário na página e nas APIs existentes.
Tokens, componentes, tipografia e cores vêm do design system do SaaS.

- Semana de segunda a domingo em linhas compactas, abrir/fechar dia, expediente,
  intervalos reais e replicação somente após confirmação dos dias de destino.
- Profissionais, exceções CLOSED/REPLACE_WINDOWS e histórico separado, somente
  leitura. Uma composição histórica pode ser copiada para uma nova edição.
- Resumo lateral no desktop e abaixo do editor em telas menores.
- Rascunhos únicos são carregados; múltiplos rascunhos exigem escolha explícita.
  Todas as páginas do catálogo são lidas antes dessa decisão.
- A edição gera uma revisão agregada completa. A leitura de impacto antecede a
  confirmação explícita de publicação, que usa expectedRevision e idempotência.
- Alteração concorrente da publicação durante a edição exige revisar novamente
  o rascunho preservado. A publicação definitiva continua revalidada pelo backend.
- Sucesso somente depois da leitura oficial da publicação. A Agenda operacional
  recebe invalidação no mesmo documento e entre abas via evento/storage; volta a
  consultar o bootstrap real, preservando indisponibilidades e bloqueios.

## Estados locais, persistidos e publicados

1. **Alterações somente locais**: nenhuma gravação até salvar a revisão.
2. **Rascunho salvo no servidor**: composição imutável ainda não publicada.
3. **Configuração publicada**: vigência e conteúdo oficialmente retornados.

“Descartar alterações locais” abandona apenas a edição. Não existe DELETE nem
contrato para abandonar um rascunho persistido. O registro salvo permanece no
histórico e pode voltar a aparecer como candidato após recarregar a página.

Quando a revisão é criada, seu ID é preservado imediatamente, antes da leitura
de impacto. Se essa leitura falhar, a retomada consulta o mesmo ID, sem criar
outra revisão. Se a publicação for recusada, o rascunho continua salvo, sem
mensagem de sucesso. Se a resposta ficar incerta, edição/descarte ficam bloqueados
e a repetição conserva a mesma intenção, corpo, versão e chave idempotente.
Uma edição posterior deliberada desse snapshot exige nova revisão imutável.

## Bloqueio pontual: retornar à herança

O retorno de uma personalização profissional ao horário geral **não foi
implementado nem simulado**. Não há botão que publique calendário vazio ou
artificialmente irrestrito.

Evidências:

- `src/lib/agenda/foundation.ts`, `availableWindows`: sem calendário profissional
  vigente, utiliza as janelas gerais; havendo calendário profissional, calcula a
  interseção. Calendário profissional sem janelas significa indisponibilidade.
- `src/lib/agenda/calendars.ts`, `publishCalendar`: encerra a publicação anterior
  somente junto à publicação de uma sucessora do mesmo escopo/profissional.
- `20261103120000_agenda_calendar_publication`, `agenda_deferred_calendar`:
  fechamento isolado é proibido; exige sucessora publicada e evidência da mesma
  transação (`Supersession requires atomic successor`).

Menor ampliação proposta, ainda não implementada:

- Contrato de proprietário para encerrar a personalização em instante explícito,
  com expectedRevision, motivo, idempotência, lock por tenant/escopo/profissional,
  Serializable, impacto e auditoria before/after na mesma transação.
- Migration incremental substituindo apenas os guards necessários
  (`agenda_guard_calendar` e `agenda_deferred_calendar`), admitindo encerramento
  monotônico específico de PROFESSIONAL sem sucessora mediante evento auditado
  dedicado. Preservar filhos, cabeçalho histórico e DELETE proibido. Os campos
  existentes effectiveUntil/supersededById já representam término e seu autor;
  nenhuma nova coluna é necessária para o caso mínimo.
- Rejeitar com 409 escopos gerais, versões obsoletas, revisões já delimitadas e
  situações com publicações profissionais futuras incompatíveis. Não cancelar
  atendimentos. Após o término, a disponibilidade real passa a não encontrar um
  calendário profissional vigente e naturalmente usa o calendário geral.
- Definir separadamente eventual desistência de publicação futura; não apagar
  nem alterar silenciosamente uma revisão futura já publicada.

Esse ponto depende de autorização; a C.2 não é declarada integralmente concluída.

## Complemento: novo atendimento

O formulário operacional mantém cliente cadastrado ou cliente sem cadastro com
nome obrigatório, seleção múltipla de serviços/combos e preview oficial.
Proprietário e assistente escolhem profissional; o seletor do barbeiro fica
restrito ao vínculo próprio, além da autorização já existente no backend.

“Canal de origem” é separado da autoria. O formulário explica que o autor vem da
sessão autenticada; não envia createdById, actorId, papel ou tenant. O serviço real
continua obtendo o ator na transação. O resumo mostra profissional, início,
término, duração, preço e disponibilidade do preview oficial, com aviso de nova
validação ao salvar. Nenhuma reserva é feita pelo preview.

## Arquivos desta evolução C.2

Evoluídos, preservando os contratos anteriores:

```text
src/app/dashboard/configuracoes/horarios-agenda/page.tsx
src/features/agenda/calendars/calendar-manager.tsx
src/features/agenda/components/agenda-screen.tsx
src/features/agenda/components/appointment-form.tsx
src/features/agenda/controller.ts
```

Acrescentados:

```text
src/features/agenda/calendars/compact-week.tsx
src/features/agenda/calendars/operating-controller.ts
src/features/agenda/calendars/operating-dialogs.tsx
src/features/agenda/calendars/operating-helpers.ts
src/features/agenda/calendars/operating-history.tsx
src/features/agenda/calendars/operating-hours-screen.tsx
src/features/agenda/calendars/operating-summary.tsx
src/features/agenda/calendars/operating-types.ts
src/features/agenda/calendars/professional-hours.tsx
tests/setup/operating-hours.ts
tests/unit/agenda-operating-hours.test.ts
tests/unit/agenda-create-ui-complement.test.ts
docs/06-operacao/agenda-c2-interface.md
```

Nenhuma API, regra financeira, schema, migration, dependência ou arquivo de
ambiente alterado nesta evolução. Os demais arquivos C/C.1 permanecem no worktree.

## Validação e limites

29 testes C.2 novos: 25 de configuração/retomada e 4 do complemento de atendimento.
Suíte local: 1.690 testes passaram, 39 opt-in ignorados. Testes PostgreSQL não
executados; nenhum acesso a banco, migration aplicada, commit ou push.

Slots configuráveis, higienização, antecedência, política de cancelamento e janela
máxima continuam fora do escopo C.3 e não aparecem como controles funcionais.
O DTO atual não oferece autoria nominal de calendários; a interface não inventa
essa informação. A inspeção visual autenticada com dados reais permanece para o
ambiente autorizado; testes de renderização não substituem essa validação.

## Validações finais e inventário Git

- Agenda/interface: 439 passaram; 37 opt-in ignorados.
- Suíte completa: 1.690 passaram; 39 opt-in ignorados.
- TypeScript, build webpack, lint de todos os TS/TSX alterados/novos e git diff --check: passaram.
- Prisma Client gerado pelo script de build existente; sem conexão ou migration.
- 18 migrations preservadas, schema e dependências sem diff. Nada staged.
- C.2: 5 arquivos compartilhados evoluídos e 13 acrescentados, listados acima.

Inventário integral do worktree, incluindo C/C.1 preexistentes:

```text
 M docs/05-api/agenda.md
 M src/app/dashboard/page.tsx
 M src/components/views/agenda-views.tsx
 M src/features/checkout/components/checkout-screen.tsx
 M src/features/settings/components/settings-view.tsx
 M src/features/settings/settings-cards.ts
 M src/lib/agenda/authorization.ts
 M src/lib/agenda/availability.ts
 M src/lib/agenda/client.ts
 M src/lib/agenda/factory.ts
 M src/lib/agenda/http.ts
 M src/lib/agenda/production.ts
 M src/lib/agenda/queries.ts
 M src/lib/agenda/validation.ts
 M tests/setup/prisma-mock.ts
 M tests/unit/agenda-barber-migration.test.ts
 M tests/unit/settings-cards.test.ts
?? docs/06-operacao/agenda-c1-entrega.md
?? docs/06-operacao/agenda-c2-interface.md
?? prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql
?? src/app/api/agenda/appointments/preview/route.ts
?? src/app/api/agenda/calendars/[id]/publish/route.ts
?? src/app/api/agenda/calendars/[id]/route.ts
?? src/app/api/agenda/calendars/route.ts
?? src/app/dashboard/configuracoes/horarios-agenda/page.tsx
?? src/features/agenda/calendars/calendar-manager.tsx
?? src/features/agenda/calendars/compact-week.tsx
?? src/features/agenda/calendars/exceptions-editor.tsx
?? src/features/agenda/calendars/operating-controller.ts
?? src/features/agenda/calendars/operating-dialogs.tsx
?? src/features/agenda/calendars/operating-helpers.ts
?? src/features/agenda/calendars/operating-history.tsx
?? src/features/agenda/calendars/operating-hours-screen.tsx
?? src/features/agenda/calendars/operating-summary.tsx
?? src/features/agenda/calendars/operating-types.ts
?? src/features/agenda/calendars/professional-hours.tsx
?? src/features/agenda/calendars/types.ts
?? src/features/agenda/calendars/week-editor.tsx
?? src/features/agenda/components/agenda-grid.tsx
?? src/features/agenda/components/agenda-list.tsx
?? src/features/agenda/components/agenda-screen.tsx
?? src/features/agenda/components/agenda.module.css
?? src/features/agenda/components/appointment-card.tsx
?? src/features/agenda/components/appointment-form.tsx
?? src/features/agenda/components/block-form.tsx
?? src/features/agenda/components/details.tsx
?? src/features/agenda/components/feedback.tsx
?? src/features/agenda/components/toolbar.tsx
?? src/features/agenda/controller.ts
?? src/features/agenda/helpers.ts
?? src/features/agenda/http.ts
?? src/features/agenda/types.ts
?? src/lib/agenda/calendar-validation.ts
?? src/lib/agenda/calendars.ts
?? src/lib/agenda/preview.ts
?? tests/fixtures/agenda-migrations-before-c1.json
?? tests/integration/agenda-calendars-postgres.test.ts
?? tests/routes/agenda-calendars.test.ts
?? tests/routes/agenda-preview.test.ts
?? tests/setup/agenda-interface.ts
?? tests/setup/operating-hours.ts
?? tests/unit/agenda-calendar-migration.test.ts
?? tests/unit/agenda-calendar-ui.test.ts
?? tests/unit/agenda-calendars.test.ts
?? tests/unit/agenda-create-ui-complement.test.ts
?? tests/unit/agenda-interface.test.ts
?? tests/unit/agenda-operating-hours.test.ts
?? tests/unit/agenda-preview.test.ts
```

Estatística agregada: 68 arquivos (17 modificados rastreados, 51 novos não rastreados), +2997/−161 linhas, zero staged.
