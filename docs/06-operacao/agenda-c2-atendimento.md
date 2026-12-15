# Complemento C.2 — painel de atendimento

Branch `feat/agenda-operacional`, base `f7e3fb9`. Evolução de interface sobre o
worktree C/C.1/C.2 existente, sem descartar alterações de horários ou Checkout.

## Comportamento

- O botão Novo atendimento e a célula disponível mantêm o painel lateral, com
  data, horário e profissional preenchidos pelo contexto. Em telas menores, o
  Sheet ocupa a largura disponível, com corpo rolável e rodapé de confirmação
  separado. Os componentes e tokens são os existentes no SaaS.
- Cliente cadastrado: pesquisa limitada a 20 vínculos ativos do tenant por nome
  ou telefone; resultado contém nome e telefone mascarado quando disponível.
  A seleção pode ser limpa para trocar o cliente.
- Cliente sem cadastro: nome obrigatório e telefone opcional pelo contrato real
  de snapshot. Não cria CustomerAccount. Contatos históricos suportados são
  preservados na edição; não se inventam dados de cadastro.
- Catálogo compacto com busca, categorias reais dos serviços, grupo de combos,
  duração, preço informativo, inclusão/remoção e quantidade. Combos continuam
  sendo PACKAGE com composição oficial, nunca serviços avulsos fabricados.
- Trocar profissional preserva os itens e destaca incompatibilidades. Não há
  remoção silenciosa; seleção inválida bloqueia preview e confirmação.
- Proprietário/assistente escolhem profissionais; BARBER permanece no próprio
  vínculo. Além do seletor bloqueado, o controlador recusa outra seleção e a
  autorização existente do servidor continua sendo a autoridade.
- Preview automático após 350 ms da seleção válida. Novas alterações invalidam
  a resposta anterior; respostas tardias, inclusive erros, são ignoradas. Durante
  a consulta é possível continuar editando. Não existe reserva pelo preview.
- Rodapé mostra quantidade, duração, término e total oficiais. O resumo inclui
  subtotal e componentes. Confirmar atendimento só habilita com preview atual,
  identificação válida e sem incompatibilidade, conflito ou operação em curso.
- Escrita definitiva continua usando serviço transacional e expectedVersion.
  Uma resposta incerta conserva corpo/chave e bloqueia nova intenção; conflito
  invalida o preview anterior. Auditoria e snapshots não foram enfraquecidos.

## Autor e canal

`AppointmentOrigin` já admite ADMIN, WALK_IN, MOBILE e PUBLIC_WEB. O painel
administrativo, inclusive quando operado pelo próprio barbeiro, usa ADMIN; a
distinção de autor é feita pelo CheckoutActor histórico, não por um enum novo.
O formulário não oferece select livre de canal. A ação explícita de encaixe
presencial usa WALK_IN, já validado pelo schema Zod e pelos guards existentes.
As APIs administrativas continuam recusando MOBILE/PUBLIC_WEB.

Nome e papel do autor vêm de `Appointment.createdBy` → `CheckoutActor`, com FK
composta por tenant. O frontend nunca informa ator, papel ou tenant. A edição
não muda autoria original. O detalhe exibe autor, canal, criação e atualização;
o cartão da grade mostra duração, sem nome do autor.

## Ampliações de leitura, sem alteração estrutural

- Detalhes/listagem: `createdBy: { name, role }` e `updatedAt`, a partir de
  snapshots e timestamps existentes. Não retorna IDs de usuário, e-mail ou
  credenciais do operador.
- Bootstrap: categoria ativa do serviço `{ id, name }` ou null.
- Clientes do bootstrap: busca por nome/telefone dentro do tenant, com limite
  existente, retornando `phoneMasked` ou null. Nunca devolve telefone bruto nesse
  catálogo. A busca usa correspondência textual dos valores armazenados; não
  cria índice ou normalização persistida de telefones antigos.

Nenhuma mudança em schema, migrations, dependências, `.env`, regras financeiras,
retry transacional ou transações de criação/edição.

## Validação e limites

14 testes adicionais em `tests/unit/agenda-appointment-panel.test.ts`, incluindo
seleção incompatível, preview tardio, conflito, contatos na edição, autoria,
mascaramento e restrições do barbeiro. Testes anteriores preservados, com duas
expectativas ajustadas para Inclusão e para o campo de leitura phoneMasked; os
fixtures tipados incluem os novos campos reais do DTO.

Os testes existentes continuam cobrindo autorização por papel, tenant, snapshots,
revalidação definitiva, expectedVersion, rollback e repetição idempotente.
Nenhum teste PostgreSQL é executado nesta entrega. A revisão visual autenticada
com dados reais deve ser feita no ambiente autorizado.

O retorno da personalização profissional à herança do horário geral continua
pendente, conforme `agenda-c2-interface.md`; este complemento não implementa
nem simula essa operação. Políticas C.3 continuam fora do escopo.

Para revisar a interface, reinicie `npm.cmd run dev` no PowerShell autorizado,
com a URL temporária já configurada, e abra `/dashboard?view=agenda`.

## Arquivos e validações desta entrega

Evoluídos:

```text
src/features/agenda/components/agenda-screen.tsx
src/features/agenda/components/appointment-card.tsx
src/features/agenda/components/appointment-form.tsx
src/features/agenda/components/details.tsx
src/features/agenda/controller.ts
src/features/agenda/types.ts
tests/setup/agenda-interface.ts
tests/unit/agenda-interface.test.ts
src/lib/agenda/presentation.ts
src/lib/agenda/queries.ts
tests/setup/agenda.ts
tests/unit/agenda-availability-blocks.test.ts
```

Acrescentados:

```text
docs/06-operacao/agenda-c2-atendimento.md
src/features/agenda/components/appointment-catalog.tsx
src/features/agenda/components/appointment-customer.tsx
tests/unit/agenda-appointment-panel.test.ts
```

- 14 testes novos; suíte completa: 1.704 aprovados, 39 opt-in ignorados.
- TypeScript, build webpack, lint dos arquivos alterados/novos e git diff --check passaram.
- Build exigiu parar dois processos Next deste projeto que bloqueavam a DLL do Prisma, conforme autorização anterior. Não se reiniciou o servidor com outra conexão.
- Uma execução de testes em paralelo com build teve timeout no teste de preservação das migrations. A repetição sem build concorrente passou, sem alterar teste ou timeout.
- Hashes comparados com o início desta entrega: os 18 SQLs, schema, dependências, lockfile, globals.css e Tailwind permaneceram idênticos. Nenhum arquivo anterior removido.
- Nenhum banco externo acessado, migration aplicada, commit ou push.
