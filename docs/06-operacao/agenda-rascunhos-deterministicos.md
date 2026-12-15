# Horários — retomada determinística de alterações

Branch `feat/agenda-operacional`, base `f7e3fb9`. Evolução do worktree existente,
sem banco externo, schema, migration, exclusão ou alteração de snapshots.

## Seleção ao entrar

Não existe mais o modal automático “Qual alteração deseja continuar?”.

1. Manter a edição local não salva quando houver atualização dos dados.
2. Sem edição local, priorizar o rascunho compatível ativo na sessão da aba.
3. Caso contrário, escolher o compatível com maior revisão, criação mais recente
   e, por último, menor ID em ordem lexical estável, independente do locale.
4. Sem candidato compatível, mostrar a configuração publicada.

`effectiveFrom` não determina recência. A data real de criação é derivada da
auditoria de criação/revisão existente. Data de aplicação e data de criação
continuam tendo significados diferentes.

Na aba, sessionStorage guarda somente IDs opacos do rascunho ativo e da última
publicação confirmada. Eles são conferidos contra os dados autorizados retornados
pelo servidor; um ID ausente/incompatível não é usado. Sem storage, a seleção
determinística continua disponível, e o controlador mantém sua seleção em memória.

## Compatibilidade comprovada, somente leitura

O DTO recebeu `createdAt`, `sourceCalendarId`, `basePublicationId` e
`draftCompatible`. São informações derivadas; nenhuma coluna ou campo financeiro
foi adicionado. Os contratos de escrita e a auditoria permanecem iguais.

O leitor usa apenas eventos imutáveis do mesmo tenant e a cadeia de origem já
registrada em sourceCalendarId. Cada ancestral precisa ter revisão menor e o
mesmo escopo/profissional. Uma publicação posterior da revisão que serviu de
origem não é confundida com a base existente quando o rascunho foi criado.
Marcadores transacionais são comparados como BigInt no servidor e não retornam
no DTO; registros legados podem ser comprovados pela cronologia persistida.

Base substituída, publicação encerrada, fuso incompatível, evidência ausente ou
inconsistente e contexto ainda futuro não são escolhidos automaticamente. Para
profissionais, o horário geral publicado também deve ser compatível com a criação.
Esses rascunhos continuam no histórico, sem DELETE, backfill ou descarte persistido.

Consultas de origem/auditoria e publicação são compartilhadas dentro de cada
leitura. Há proteção contra ciclos; não se usa um corte arbitrário de revisões
que tornaria incompatível uma cadeia longa legítima.

Essa classificação serve à retomada da interface. Publicação definitiva continua
revalidando autorização, estado, versão, impacto e guards transacionais existentes.

## Experiência

- Rascunho retomado: aviso “Continuando alterações salvas”, com “Descartar
  alterações locais” e “Ver histórico”. Não há lista de escolha na tela inicial.
- Histórico: “Continuar a partir desta revisão”. Um rascunho compatível é retomado;
  uma revisão histórica/publicada vira uma nova composição local, sem gravar nada.
- Se há alterações locais não salvas, a troca exige confirmação explícita. Cancelar
  mantém cada campo; confirmar descarta somente o estado local, sem apagar registros.
- Após publicar, carregar exatamente a publicação confirmada, limpar a referência
  de rascunho ativo e manter revisões anteriores no histórico. Uma publicação
  lembrada que tenha sido substituída/encerrada não sobrepõe a configuração atual.
- Uma nova proposta só é preparada quando o proprietário edita um campo ou escolhe
  explicitamente uma revisão como base. Leitura, navegação e retomada não criam
  revisão, ator, auditoria ou idempotência no servidor.
- O descarte continua sendo local: o rascunho persistido não é excluído. Pode ser
  retomado explicitamente pelo histórico, conforme o contrato já existente.

## Validação

Os testes adicionais cobrem ausência de rascunho, retomada única, vários candidatos,
prioridade da sessão, base substituída, marcadores antigos, desempates, publicação
e retorno à página, troca manual, proteção de alterações locais, ausência de modal,
proveniência tenant-safe e cadeias longas. Testes anteriores foram preservados,
com expectativas da antiga seleção modal atualizadas para o comportamento aprovado.

Nenhum teste PostgreSQL real nem revisão visual autenticada foi executado.

## Arquivos desta evolução

Evoluídos:

```text
src/features/agenda/calendars/operating-controller.ts
src/features/agenda/calendars/operating-dialogs.tsx
src/features/agenda/calendars/operating-helpers.ts
src/features/agenda/calendars/operating-history.tsx
src/features/agenda/calendars/operating-hours-screen.tsx
src/features/agenda/calendars/operating-types.ts
src/lib/agenda/calendars.ts
tests/setup/operating-hours.ts
tests/unit/agenda-calendars.test.ts
tests/unit/agenda-operating-hours.test.ts
tests/setup/agenda.ts
```

Acrescentados:

```text
docs/06-operacao/agenda-rascunhos-deterministicos.md
src/features/agenda/calendars/draft-session.ts
src/lib/agenda/calendar-draft-metadata.ts
tests/unit/agenda-calendar-draft-metadata.test.ts
tests/unit/agenda-draft-selection.test.ts
```

## Resultado das validações

- 18 testes novos de seleção/proveniência, todos aprovados.
- Suíte completa: 1.768 aprovados e 47 PostgreSQL/opt-in ignorados, com um worker em forks.
- TypeScript, build Next webpack, lint dos arquivos alterados/novos e git diff --check: passaram.
- As tentativas que falharam por memória/inicialização/encerramento do runner foram repetidas sem alterar assertions, dependências ou testes ignorados.
- As respostas de criação/publicação permaneceram iguais; os campos novos são somente dos DTOs de leitura.
- Hashes brutos confirmam schema, 19 migrations preexistentes, dependências, lockfile, globals.css e Tailwind idênticos ao início. Nenhum arquivo anterior removido.
- Nenhum banco externo acessado, migration criada/aplicada, commit ou push.
