# Agenda — retorno auditado ao horário geral

Base `feat/agenda-operacional`, HEAD `f7e3fb9`. Implementação local; nenhuma
conexão externa, aplicação de migration, commit ou push.

## Contrato

`POST /api/agenda/calendars/professionals/[id]/inherit`

Somente proprietário. Tenant, identidade e papel vêm exclusivamente da sessão;
o ID da rota é apenas o profissional alvo. Header `Idempotency-Key` obrigatório.
Corpo estrito:

```json
{
  "expectedRevision": 1,
  "expectedShopRevision": 1,
  "reason": "Profissional passa a seguir os horários gerais"
}
```

Retorna DTO explícito com `professionalId`, `inherited`, `changed`, `effectiveAt`,
`timezone`, calendário geral e publicação individual encerrada, ou null quando
não existia personalização vigente. Não retorna ator bruto, tenant, credenciais
ou informações financeiras. O início é o instante real obtido do PostgreSQL,
nunca um timestamp escolhido pelo navegador.

## Transação e concorrência

1. Revalidar proprietário, tenant ativo, vínculo atual e idempotência.
2. Antes de qualquer INSERT, executar a pré-condição dentro da mesma transação
   Serializable, usando o cliente recebido. Locks advisory transacionais de SHOP
   e PROFESSIONAL seguem ordem fixa; o lock profissional é o mesmo da publicação.
3. Conferir profissional ativo e inexistência de publicação individual futura.
   Se houver, HTTP 409 com a mensagem funcional aprovada; nem ator é criado.
4. Conferir versões esperadas, publicação individual vigente aberta e calendário
   geral vigente no mesmo fuso. Publicação já delimitada gera conflito.
5. Gravar auditoria integral before/after, conteúdo agregado, motivo, versão e
   ator na mesma transação; depois alterar somente effectiveUntil/supersededById.
6. Guard imediato e diferido verificam a evidência estampada pelo banco e
   recusam ausência/ambiguidade de auditoria, futura ou contexto incompatível.
7. Persistir resposta canônica na idempotência, sem saleId fictício. Replay é
   retornado antes das novas pré-condições; payload divergente retorna 409.

Ausência de personalização retorna sucesso com `changed=false`, sem alteração de
calendário nem auditoria de encerramento fictícia. Uma nova chave pode armazenar
esse no-op; a mesma chave reproduz exatamente a primeira resposta.

O helper transacional existente recebeu apenas uma pré-condição opcional,
executada após replay e antes do ator. As demais operações mantêm seu comportamento.
Retries existentes continuam limitados a 40001/40P01; 409 não gera repetição.

Na disputa entre retorno e publicação futura:

- se a publicação vencer, o retorno encontra a futura e falha antes de escrever;
- se o retorno vencer, os guards recusam publicar um rascunho criado antes dele.
  O marcador transacional original da criação é comparado ao do retorno. Usa-se
  o menor marcador de criação, para que auditoria acrescentada depois não faça
  um rascunho histórico parecer novo;
- nova personalização exige uma nova revisão em uma nova transação, posterior
  ao retorno. A publicação não é proibida para sempre; é uma nova intenção;
- conteúdo e versão da publicação encerrada não são modificados. Não se cria
  calendário vazio nem se afrouxa a constraint de vigência.

## Interface

O botão aparece somente havendo personalização publicada vigente ou futura.
A confirmação identifica o profissional, horário local de referência, fuso,
revisão e composição do calendário geral, motivo e preservação do histórico.
O instante efetivo é confirmado pelo servidor.

Sucesso recarrega os registros oficiais e invalida o bootstrap da Agenda pelos
eventos já usados no mesmo documento/entre abas. A ausência de calendário
individual vigente utiliza o geral pela regra original de disponibilidade.

No 409: nenhuma mensagem de sucesso; edição e personalização são preservadas;
registros são atualizados; há navegação para a publicação futura destacada no
histórico. Não ocorre retry automático. Resposta incerta de rede preserva a
mesma intenção e bloqueia mudança de dados até repetição explícita.

## Migration incremental

`20261104120000_agenda_professional_calendar_inheritance`

- Uma transação BEGIN/COMMIT e um lock de escrita em ScheduleCalendar.
- Exatamente duas funções substituídas, assinaturas mantidas:
  `agenda_guard_calendar()` e `agenda_deferred_calendar()`.
- Zero tabelas, colunas, enums, FKs, índices, CHECKs ou triggers criados/alterados.
- Nenhum DROP, backfill, INSERT, UPDATE ou DELETE de dados históricos.
- O CHECK `effectiveUntil > effectiveFrom` permanece intacto; intervalo vazio
  não representa anulação. Publicações futuras continuam intactas e bloqueiam
  o retorno, conforme a decisão aprovada.
- A exceção de encerramento sem sucessora é exclusiva da transição auditada
  PROFESSIONAL vigente/aberta; supersessão normal continua exigindo sucessora.
- Dezoito migrations anteriores preservadas; manifesto de regressão em
  `tests/fixtures/agenda-migrations-before-inheritance.json`.

## PostgreSQL futuro: opt-in protegido

O teste novo é desativado por padrão. NÃO aplica migration nem executa DDL.
Pré-requisito: nova migration já aplicada por procedimento autorizado separado
na branch descartável. O teste confere sua aplicação ativa e checksum antes de
criar fixtures. Não execute este bloco sem a autorização de banco apropriada.

No PowerShell autorizado, com DATABASE_URL temporária já definida:

```powershell
if (-not $env:DATABASE_URL) { throw 'DATABASE_URL temporária ausente.' }
$agendaInheritanceTarget = [Uri]$env:DATABASE_URL
if ($agendaInheritanceTarget.Host -cne 'ep-crimson-frost-acs98hkz.sa-east-1.aws.neon.tech') {
  throw 'Host não autorizado.'
}
$env:AGENDA_INHERITANCE_POSTGRES_URL = $env:DATABASE_URL
$env:AGENDA_INHERITANCE_POSTGRES_CONFIRM = 'DISPOSABLE_NEON'
try {
  npx.cmd vitest run tests/integration/agenda-inheritance-postgres.test.ts --maxWorkers=1
  if ($LASTEXITCODE -ne 0) { throw 'Validação PostgreSQL falhou.' }
} finally {
  Remove-Item Env:AGENDA_INHERITANCE_POSTGRES_URL -ErrorAction SilentlyContinue
  Remove-Item Env:AGENDA_INHERITANCE_POSTGRES_CONFIRM -ErrorAction SilentlyContinue
  Remove-Variable agendaInheritanceTarget -ErrorAction SilentlyContinue
}
```

O guard é repetido antes do import dinâmico e de criar PrismaClient. URL explícita,
sem dotenv; descoberta de .env desabilitada no cliente. Importar singleton é
proibido. Sete cenários usam rollback integral. A disputa usa dois clientes e
transações reais: seus registros exclusivos são inventariados por prefixo e IDs
para descarte junto com a branch, sem limpeza que contorne guards. Todos os
clientes são desconectados no finally; timeouts limitam queries/transações.

Esta entrega não afirma validação PostgreSQL real nem revisão visual autenticada.

## Arquivos desta entrega

Evoluídos:

```text
src/features/agenda/calendars/operating-controller.ts
src/features/agenda/calendars/operating-dialogs.tsx
src/features/agenda/calendars/operating-history.tsx
src/features/agenda/calendars/operating-hours-screen.tsx
src/features/agenda/calendars/operating-types.ts
src/features/agenda/calendars/professional-hours.tsx
src/lib/agenda/calendar-validation.ts
src/lib/agenda/calendars.ts
tests/unit/agenda-operating-hours.test.ts
src/lib/agenda/factory.ts
src/lib/agenda/production.ts
src/lib/agenda/transaction.ts
```

Acrescentados:

```text
docs/06-operacao/agenda-retorno-horario-geral.md
prisma/migrations/20261104120000_agenda_professional_calendar_inheritance/migration.sql
src/app/api/agenda/calendars/professionals/[id]/inherit/route.ts
src/features/agenda/calendars/inheritance-dialog.tsx
tests/fixtures/agenda-migrations-before-inheritance.json
tests/integration/agenda-inheritance-postgres.test.ts
tests/routes/agenda-inheritance.test.ts
tests/unit/agenda-inheritance-migration.test.ts
tests/unit/agenda-inheritance-ui.test.ts
tests/unit/agenda-inheritance.test.ts
```

## Validação local concluída

- 46 testes locais novos (incluindo os 18 checksums históricos) e oito PostgreSQL opt-in preparados.
- Testes focados de herança/calendário/interface/endpoint: 91 aprovados.
- Suíte completa sequencial: 1.750 aprovados, 47 opt-in ignorados.
- Prisma validate e generate, TypeScript, build webpack, lint e git diff --check passaram.
- O schema não mudou; não foi necessário reformatá-lo.
- Houve falta de memória ao executar validações em paralelo; a repetição sequencial, com um worker nos testes, passou sem mudar expectativas.
- Dois processos Next deste projeto foram parados, conforme autorização anterior, para liberar a DLL do Prisma. Reinicie npm.cmd run dev no PowerShell autorizado; não foi usada outra conexão para reiniciar o servidor.
- Hashes brutos do início/fim confirmam que as 18 migrations anteriores, schema, dependências, lockfile e tokens do tema permaneceram idênticos. Nenhum arquivo anterior foi removido.
- PostgreSQL real e revisão visual autenticada permanecem pendentes. Não se executou o comando opt-in acima.
