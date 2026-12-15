# Revisão final pré-commit — 10/12/2026

Branch: `feat/agenda-operacional`; HEAD: `f7e3fb9b86345de46a360317b87004b69ddd98cc`. **Sem staging, commit, push, banco ou alteração funcional.**

Foram auditados os **326 arquivos originais**: 72 modificados e 254 não rastreados. Esta revisão acrescenta somente este Markdown e o JSON acompanhante: **328 arquivos finais, 72 modificados, 256 não rastreados e zero staged**. A listagem integral por status está ao final e no [JSON](revisao-pre-commit-fase2.json).

## Temporários: inconsistência resolvida

| Arquivo | Existe no filesystem | Rastreado | Ignorado | No git status |
| --- | --- | --- | --- | --- |
| .tmp-cashback-final-local-validation.mjs | Não | Não | Não | Não |
| .tmp-cashback-final-preservation.json | Não | Não | Não | Não |

Nenhum outro .tmp-* da entrega foi encontrado. Nada foi removido nesta revisão: os 14 temporários da validação anterior já estavam removidos. Uma indicação remanescente na interface não corresponde ao estado atual do disco/Git; a interface não foi manipulada. O padrão .tmp-* não está ignorado e merece cuidado em futuras seleções. Nenhum relatório ou inventário definitivo foi removido.

## Segurança e exclusões

A varredura redigida dos 326 candidatos encontrou **zero chaves privadas, tokens operacionais reconhecidos, binários, logs, dumps, caches ou arquivos .env** na seleção. Nove ocorrências foram identificadas como fixtures de teste ou marcadores de redação; seus valores não foram exibidos. Não foram abertos valores de credenciais de .env.

.env* está ignorado e não rastreado. node_modules, .next, coverage, next-env.d.ts, tsbuildinfo e PEM também possuem regras de exclusão; nenhum aparece no plano. Há zero arquivos originais excluídos por achado de segurança; os relatórios JSON definitivos são evidências sanitizadas, não logs temporários, e foram preservados. A varredura por padrões não é garantia absoluta contra formatos desconhecidos; a seleção futura deve seguir o manifesto explícito, sem incluir arquivos adicionais. Nada está staged agora.

## Grupos lógicos e dependências

As contagens abaixo são disjuntas por responsabilidade principal. A Fase 2 possui apenas cinco arquivos exclusivos, mas também altera arquivos compartilhados de Checkout, permissões, configurações e clientes; não deve ser interpretada como um commit autônomo de cinco arquivos. Os 117 testes e dez migrations são categorias próprias, sem duplicação na soma.

| Grupo | Arquivos finais | Objetivo | Dependências | Mensagem se houver futura extração independente |
| --- | ---: | --- | --- | --- |
| Agenda operacional, Checkout e componentes compartilhados | 112 | Agenda, calendários, fuso operacional, preview, encaixe, atualização localizada, navegação, Checkout e integração compartilhada. | schema_shared, migrations, customers, cashback_phase1, cashback_phase2, tests | `feat(agenda): conclui agenda operacional e integração com checkout` |
| Clientes administrativos | 22 | Cadastro administrativo sem conta automática; telefone, CPF, código CLI, datas e preferências tenant-safe. | schema_shared, migrations, cashback_phase1, tests | `feat(clientes): implementa cadastro administrativo tenant-safe` |
| Cashback Fase 1 e abrangência | 20 | Políticas versionadas, concessão interna, saldo, ledger, escopos, configuração e ficha do cliente. | customers, schema_shared, migrations, agenda_checkout_shared, cashback_phase2, tests | `feat(beneficios): adiciona cashback promocional versionado` |
| Cashback Fase 2 — arquivos exclusivos | 5 | Uso financeiro, geração proporcional, estorno/recuperação e integração visual com Checkout; retry/replay também modificam arquivos compartilhados. | cashback_phase1, customers, agenda_checkout_shared, schema_shared, migrations, tests, scripts | `feat(checkout): integra cashback com retry e replay idempotente` |
| Profissionais — escopo auxiliar fora do cashback | 9 | Identidade e vínculo de usuário existente, parse JSON/FormData, campos profissionais e interface da equipe. | tests, agenda_checkout_shared | `fix(profissionais): valida cadastro e vínculo tenant-safe` |
| Schema compartilhado | 1 | Modelo Prisma final reunindo Agenda, clientes e cashback, sem alterar novamente o arquivo. | migrations, customers, cashback_phase1, cashback_phase2, agenda_checkout_shared | `feat(prisma): consolida modelos de agenda clientes e cashback` |
| Migrations incrementais | 10 | Dez migrations novas em relação ao HEAD, preservadas; catálogo local total de 27. | schema_shared, tests | `feat(db): adiciona migrations incrementais de agenda clientes e cashback` |
| Testes e fixtures | 117 | Mocks comuns, rotas, unitários, regressões, manifestos de hashes e PostgreSQL opt-in. | all runtime groups, scripts, docs/06-operacao/cashback-fase2-cenario8-inventario.json, docs/06-operacao/cashback-fase2-fingerprint-auditoria.json | `test: cobre agenda clientes e cashback com rollback e concorrência` |
| Scripts de validação | 1 | Guard puro de destino descartável, também importado por testes; seu CLI histórico de 25 migrations não deve ser usado como verificador atual de 27. | tests | `chore(validation): adiciona guard de destino Neon descartável` |
| Documentação operacional e evidências | 31 | Runbooks, API, resultados, inventários sanitizados e esta revisão; dois JSONs são dependências diretas de testes. | functional delivery; two evidence JSONs must accompany test consumers | `docs: consolida operação e evidências da entrega multitenant` |

Cada grupo foi coberto pela suíte local completa de 2.525 testes, TypeScript e build aprovados em 09/12/2026. O foco Checkout/cashback teve 1.160 testes aprovados e lint de 105 arquivos zero/zero. PostgreSQL 1–8 PASS é evidência anterior, não repetida nesta revisão. Os hashes/estruturas das migrations foram conferidos pelas regressões e pelo inventário definitivo de 27/27.

### Escopo fora do cashback estrito

Foram identificados nove arquivos de produção e seis testes de profissionais que pertencem a outra solicitação acumulada. Eles não devem ser apresentados como implementação exclusiva do cashback:

- src/app/api/professionals/identity/route.ts
- src/app/api/professionals/route.ts
- src/features/professionals/components/professionals-top.tsx
- src/features/professionals/components/professionals-view.tsx
- src/features/professionals/team.ts
- src/lib/professionals/diagnostic.ts
- src/lib/professionals/http.ts
- src/lib/professionals/management.ts
- src/lib/professionals/request.ts
- tests/routes/professionals-link.test.ts
- tests/routes/professionals-request.test.ts
- tests/routes/professionals.test.ts
- tests/unit/professional-agenda-visibility.test.ts
- tests/unit/professional-management.test.ts
- tests/unit/professionals-team.test.ts

Também há mudanças globais de UI em card, dialog e navegação, além da localização/fuso da Agenda. Os testes owner-professional-link-schema e service-packages-schema incluem adaptações ao alinhamento/formato do schema, não novas regras comerciais de cashback. Esses itens permanecem no worktree e no plano agregado; sua inclusão exige revisão de escopo. Uma entrega restrita apenas ao cashback exigiria nova extração por hunks/branch e validação independente, não a exclusão cega de caminhos.

## Separação segura: duas unidades de commit

Não é seguro transformar os sete grupos pedidos em sete commits por caminho no estado atual:

1. O schema final reúne várias fases; customerAccount passou a nullable, enquanto o código do HEAD acessa c.customerAccount.name diretamente. Schema primeiro pode quebrar TypeScript/runtime; código primeiro não encontra os novos modelos/delegates no Prisma Client.
2. Checkout importa benefícios; a ficha de clientes importa CustomerBenefits; configurações e mocks também reúnem mais de uma fase.
3. Manter testes antigos até um commit posterior deixa assertions incompatíveis com o retry integral.
4. Dois JSONs em docs são dependências diretas dos testes, não podem esperar o commit documental final.

A alternativa recomendada preserva um snapshot funcional atômico e separa os documentos que não são entrada de teste. Não foi criado ou compilado um commit intermediário nesta revisão; a verificação é estática. O primeiro snapshot contém todos os arquivos funcionais/schema/migrations/testes do estado já validado, mais os dois JSONs realmente consumidos. A diferença para o worktree completo é somente documentação sem referência executável adicional.

### 1. Snapshot funcional integrado — 299 arquivos

Mensagem: `feat: integra agenda, clientes, profissionais e cashback ao checkout`

Conteúdo: **168 produção + 1 schema + 10 migrations + 117 testes + 1 script + 2 JSONs de evidência = 299**. Deve incluir explicitamente:

- docs/06-operacao/cashback-fase2-cenario8-inventario.json
- docs/06-operacao/cashback-fase2-fingerprint-auditoria.json

Dependências: as 17 migrations já existentes no HEAD são preservadas, junto das dez incrementais. Prisma Client deve ser gerado do schema deste snapshot, nunca versionar a DLL/cliente gerado. Validações já aprovadas: 1.160 focados, 2.525 locais, Prisma validate/generate 6.6.0, TypeScript, lint do escopo e build. O lint global continua preexistente. O manifesto JSON lista individualmente todos os 299 arquivos, sem comandos de staging.

### 2. Documentação operacional restante — 29 arquivos

Mensagem: `docs: consolida operação e evidências da entrega multitenant`

Conteúdo: todos os demais documentos, relatórios definitivos e os dois documentos desta revisão. Depende do commit 1. Os dois JSONs necessários aos testes já pertencem à unidade anterior. Conferir JSON, links/documentação e diff check. O manifesto JSON lista os 29 arquivos.

Se a revisão exigir mais commits por domínio, será necessário preparar schema e alterações compartilhadas por etapa em uma nova tarefa autorizada. Essa reconstrução não foi feita porque código, schema e migrations devem permanecer intactos nesta revisão.

## Lint global e CI

Estado registrado da validação final de 09/12: **13 erros em nove arquivos e 15 avisos**. Os nove arquivos estão iguais ao HEAD, conforme conferência anterior e desta revisão; não foram alterados:

| Arquivo | Erros | Regra |
| --- | ---: | --- |
| custom.d.ts | 3 | @typescript-eslint/no-explicit-any |
| next.config.ts | 1 | @typescript-eslint/no-explicit-any |
| src/components/layout/nav-user.tsx | 1 | react-hooks/set-state-in-effect |
| src/components/ui/sidebar.tsx | 1 | react-hooks/purity |
| src/components/views/marketing-views.tsx | 1 | react-hooks/set-state-in-effect |
| src/features/barbershops/components/DeleteBarbershopDialog.tsx | 2 | react/no-unescaped-entities |
| src/features/services/components/services-view.tsx | 2 | react-hooks/set-state-in-effect |
| src/hooks/use-mobile.tsx | 1 | react-hooks/set-state-in-effect |
| tailwind.config.js | 1 | @typescript-eslint/no-require-imports |

Não há workflow CI versionado nas localizações usuais verificadas, nem hook local ativo/customizado identificado. Regras remotas de proteção de branch não foram consultadas. **Qualquer CI obrigatório que execute npm run lint falhará**, mesmo que os erros sejam alheios; não é possível afirmar a política remota efetiva. Git sozinho não bloqueia o commit por ESLint.

Recomendação: corrigir o lint global separadamente. Se houver exceção temporária, documentá-la e obter aprovação explícita do responsável pelo CI; não desativar regras ou declarar o lint verde silenciosamente. Nenhum erro alheio foi corrigido aqui.

## Riscos e prontidão

- O plano é de integração multitenant ampla, não de cashback isolado; profissionais/UI e outras solicitações acumuladas precisam de revisão consciente.
- As dez migrations e o schema final precisam permanecer juntos ao código compatível. O plano não autoriza deploy, reparos ou migrações em produção.
- O guard de script é também uma dependência de testes; seu modo CLI histórico fixa 25 migrations e não deve ser executado no ambiente de 27.
- O banco Neon é descartável: bootstrap + 64 fixtures antigas + 81 novas = 146 registros documentados. Nenhuma fixture foi acessada ou removida nesta revisão.
- A baseline v2 é prospectiva; não certifica retroativamente campos não arquivados. O v1 histórico permanece intacto.
- O lint global impede declarar a validação global totalmente verde. Produção, schema, migrations e .env não foram editados.

**Pronta para revisão; não para staging indiscriminado nem aprovação automática de PR.** A sequência acima só deve ser executada após revisão do escopo e da política de lint/CI. Não foi executado git add, commit, push, servidor, Prisma ou PostgreSQL.

## Todos os arquivos por status Git

### Status ` M` — 72 arquivos

| Arquivo | Grupo principal | Commit proposto |
| --- | --- | ---: |
| docs/05-api/agenda.md | Documentação operacional e evidências | 2 |
| prisma/schema.prisma | Schema compartilhado | 1 |
| src/app/api/professionals/route.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/app/dashboard/page.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/layout/nav-main.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/layout/nav-secondary.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/ui/card.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/ui/dialog.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/views/agenda-views.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/components/views/perfil-empresa-views.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/components/cash-panel.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/components/checkout-screen.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/components/payments.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/components/receipt.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/controller.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/checkout/types.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/customers/components/customer-view.tsx | Clientes administrativos | 1 |
| src/features/professionals/components/professionals-top.tsx | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/features/professionals/components/professionals-view.tsx | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/features/settings/components/settings-view.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/settings/settings-cards.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/appointments.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/authorization.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/availability.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/checkout.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/client.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/dates.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/errors.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/factory.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/foundation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/http.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/presentation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/production.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/queries.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/snapshots.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/transaction.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/validation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/bootstrap.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/cancellation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/client.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/factory.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/finalization.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/history.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/presentation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/production.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/sales.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/transaction.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/checkout/validation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/permissions.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| tests/routes/agenda.test.ts | Testes e fixtures | 1 |
| tests/routes/checkout-bootstrap.test.ts | Testes e fixtures | 1 |
| tests/routes/checkout-history.test.ts | Testes e fixtures | 1 |
| tests/routes/professionals.test.ts | Testes e fixtures | 1 |
| tests/setup/agenda.ts | Testes e fixtures | 1 |
| tests/setup/checkout.ts | Testes e fixtures | 1 |
| tests/setup/prisma-mock.ts | Testes e fixtures | 1 |
| tests/unit/agenda-availability-blocks.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-barber-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-domain.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-edit-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-foundation-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-history-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-history-operations.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-injection.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-payment-controller.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-payment-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-register-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/owner-professional-link-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/service-packages-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/settings-cards.test.ts | Testes e fixtures | 1 |

### Status `??` — 256 arquivos

| Arquivo | Grupo principal | Commit proposto |
| --- | --- | ---: |
| docs/06-operacao/agenda-c1-entrega.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-c2-atendimento.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-c2-interface.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-encaixe-autorizado.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-linha-horario-atual.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-rascunhos-deterministicos.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/agenda-retorno-horario-geral.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/beneficios-fase1.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/beneficios-fase2-checkout.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/beneficios-validade-abrangencia.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-cenario8-corrigido-inventario.json | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-cenario8-corrigido-resultado.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-cenario8-inventario.json | Documentação operacional e evidências | 1 |
| docs/06-operacao/cashback-fase2-cenario8-resultado.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-cenario8-v2-inventario.json | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-cenario8-v2-resultado.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-entrega-final.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-fingerprint-auditoria.json | Documentação operacional e evidências | 1 |
| docs/06-operacao/cashback-fase2-fingerprint-auditoria.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-inventario-final-worktree.json | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-inventario-final-worktree.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-inventario-worktree.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-fase2-validacao-local-final.json | Documentação operacional e evidências | 2 |
| docs/06-operacao/cashback-validacao-neon-vazio.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/clientes-administrativos.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/clientes-dados-adicionais.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/fuso-centralizado-barbearia.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/fuso-operacional-confirmado.md | Documentação operacional e evidências | 2 |
| docs/06-operacao/revisao-pre-commit-fase2.json | Documentação operacional e evidências | 2 |
| docs/06-operacao/revisao-pre-commit-fase2.md | Documentação operacional e evidências | 2 |
| prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261104120000_agenda_professional_calendar_inheritance/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261124120000_customer_admin_profile/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261125120000_customer_administrative_details/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261126120000_customer_cashback_foundation/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261127120000_cashback_usage_scope/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261128120000_cashback_checkout/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261204120000_cashback_guard_alias_disambiguation/migration.sql | Migrations incrementais | 1 |
| prisma/migrations/20261204130000_cashback_sale_close_current_state/migration.sql | Migrations incrementais | 1 |
| scripts/cashback-fresh-neon.mjs | Scripts de validação | 1 |
| src/app/api/agenda/appointments/preview/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/agenda/calendars/[id]/publish/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/agenda/calendars/[id]/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/agenda/calendars/professionals/[id]/inherit/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/agenda/calendars/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/agenda/local-time/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/benefits/cashback/policies/[id]/publish/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/benefits/cashback/policies/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/benefits/cashback/preview/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/checkout/sales/[id]/cashback/route.ts | Cashback Fase 2 — arquivos exclusivos | 1 |
| src/app/api/company/location/preview/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/company/location/route.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/app/api/customers/[id]/benefits/grants/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/customers/[id]/benefits/lots/[lotId]/expire/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/customers/[id]/benefits/route.ts | Cashback Fase 1 e abrangência | 1 |
| src/app/api/customers/[id]/route.ts | Clientes administrativos | 1 |
| src/app/api/customers/route.ts | Clientes administrativos | 1 |
| src/app/api/customers/search/route.ts | Clientes administrativos | 1 |
| src/app/api/professionals/identity/route.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/app/dashboard/configuracoes/beneficios/page.tsx | Cashback Fase 1 e abrangência | 1 |
| src/app/dashboard/configuracoes/horarios-agenda/page.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/appointment-appearance.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/appointment-checkout.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/appointment-lanes.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/calendar-manager.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/compact-week.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/draft-session.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/exceptions-editor.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/inheritance-dialog.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-controller.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-dialogs.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-helpers.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-history.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-hours-screen.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-summary.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/operating-types.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/professional-hours.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/types.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/calendars/week-editor.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/agenda-grid.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/agenda-list.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/agenda-screen.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/agenda.module.css | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/appointment-card.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/appointment-catalog.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/appointment-customer.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/appointment-form.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/appointment-status.module.css | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/block-form.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/civil-time-choice.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/details.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/feedback.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/overlap-confirmation.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/pending-appointment.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/register-customer.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/components/toolbar.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/controller.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/current-time.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/grid-geometry.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/helpers.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/http.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/overlap-contract.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/pending-presentation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/reconciliation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/types.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/agenda/use-cancellation-close.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/benefits/api.ts | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/components/customer-benefits.tsx | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/components/policy-fields.tsx | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/components/policy-settings.tsx | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/components/policy-simulation.tsx | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/components/policy-usage.tsx | Cashback Fase 1 e abrangência | 1 |
| src/features/benefits/policy-form.ts | Cashback Fase 1 e abrangência | 1 |
| src/features/checkout/cashback.ts | Cashback Fase 2 — arquivos exclusivos | 1 |
| src/features/checkout/components/cashback-panel.tsx | Cashback Fase 2 — arquivos exclusivos | 1 |
| src/features/company/company-profile.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/company/location-fields.tsx | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/company/location-selection.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/features/customers/api.ts | Clientes administrativos | 1 |
| src/features/customers/components/customer-additional-fields.tsx | Clientes administrativos | 1 |
| src/features/customers/components/customer-cpf-field.tsx | Clientes administrativos | 1 |
| src/features/customers/components/customer-form-dialog.tsx | Clientes administrativos | 1 |
| src/features/customers/components/customer-form.module.css | Clientes administrativos | 1 |
| src/features/customers/components/customer-relationship.tsx | Clientes administrativos | 1 |
| src/features/customers/cpf.ts | Clientes administrativos | 1 |
| src/features/customers/form.ts | Clientes administrativos | 1 |
| src/features/customers/relationship.ts | Clientes administrativos | 1 |
| src/features/customers/types.ts | Clientes administrativos | 1 |
| src/features/customers/use-dialog-viewport.ts | Clientes administrativos | 1 |
| src/features/professionals/team.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/lib/agenda/bootstrap-diagnostic.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/calendar-draft-metadata.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/calendar-validation.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/calendars.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/company-location.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/local-time.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/overlap-availability.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/overlap.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/agenda/preview.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/benefits/calculations.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/benefits/checkout-calculations.ts | Cashback Fase 2 — arquivos exclusivos | 1 |
| src/lib/benefits/checkout.ts | Cashback Fase 2 — arquivos exclusivos | 1 |
| src/lib/benefits/client.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/benefits/http.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/benefits/services.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/benefits/transaction.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/benefits/validation.ts | Cashback Fase 1 e abrangência | 1 |
| src/lib/brazil-states.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/customers/details.ts | Clientes administrativos | 1 |
| src/lib/customers/http.ts | Clientes administrativos | 1 |
| src/lib/customers/profile.ts | Clientes administrativos | 1 |
| src/lib/customers/retry.ts | Clientes administrativos | 1 |
| src/lib/customers/search.ts | Clientes administrativos | 1 |
| src/lib/customers/services.ts | Clientes administrativos | 1 |
| src/lib/customers/validation.ts | Clientes administrativos | 1 |
| src/lib/operational-timezones.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| src/lib/professionals/diagnostic.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/lib/professionals/http.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/lib/professionals/management.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/lib/professionals/request.ts | Profissionais — escopo auxiliar fora do cashback | 1 |
| src/lib/tenant-location.ts | Agenda operacional, Checkout e componentes compartilhados | 1 |
| tests/fixtures/agenda-migrations-before-c1.json | Testes e fixtures | 1 |
| tests/fixtures/agenda-migrations-before-inheritance.json | Testes e fixtures | 1 |
| tests/fixtures/benefits-migrations-before.json | Testes e fixtures | 1 |
| tests/fixtures/cashback-checkout-migrations-before.json | Testes e fixtures | 1 |
| tests/fixtures/cashback-usage-migrations-before.json | Testes e fixtures | 1 |
| tests/fixtures/customer-migrations-before-details.json | Testes e fixtures | 1 |
| tests/integration/agenda-calendars-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/agenda-inheritance-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/agenda-overlap-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/benefits-checkout-concurrency-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/benefits-checkout-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/benefits-postgres.test.ts | Testes e fixtures | 1 |
| tests/integration/cashback-checkout-runtime.ts | Testes e fixtures | 1 |
| tests/integration/cashback-concurrency-barrier.ts | Testes e fixtures | 1 |
| tests/integration/cashback-concurrency-observer.ts | Testes e fixtures | 1 |
| tests/integration/cashback-evidence-fingerprint.ts | Testes e fixtures | 1 |
| tests/routes/agenda-bootstrap-diagnostic.test.ts | Testes e fixtures | 1 |
| tests/routes/agenda-calendars.test.ts | Testes e fixtures | 1 |
| tests/routes/agenda-inheritance.test.ts | Testes e fixtures | 1 |
| tests/routes/agenda-overlap.test.ts | Testes e fixtures | 1 |
| tests/routes/agenda-preview.test.ts | Testes e fixtures | 1 |
| tests/routes/benefits.test.ts | Testes e fixtures | 1 |
| tests/routes/checkout-cashback.test.ts | Testes e fixtures | 1 |
| tests/routes/company-location.test.ts | Testes e fixtures | 1 |
| tests/routes/customers.test.ts | Testes e fixtures | 1 |
| tests/routes/professionals-link.test.ts | Testes e fixtures | 1 |
| tests/routes/professionals-request.test.ts | Testes e fixtures | 1 |
| tests/setup/agenda-interface.ts | Testes e fixtures | 1 |
| tests/setup/benefits.ts | Testes e fixtures | 1 |
| tests/setup/operating-hours.ts | Testes e fixtures | 1 |
| tests/unit/agenda-appointment-appearance.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-appointment-card.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-appointment-panel.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-background-refresh.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-calendar-draft-metadata.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-calendar-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-calendar-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-calendars.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-cancellation-close.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-checkout-actions.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-create-ui-complement.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-current-time.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-draft-selection.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-edit-reason.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-grid-presentation.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-grid-scroll.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-grid-selection.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-history-navigation.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-inheritance-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-inheritance-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-inheritance.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-operating-hours.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-overlap-confirmation-flow.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-overlap-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-overlap-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-overlap.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-preview.test.ts | Testes e fixtures | 1 |
| tests/unit/agenda-view-selector.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-calculations.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-checkout-calculations.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-checkout-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-checkout-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-checkout-services.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-interface.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-policy-form.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-services.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-settings-flow.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-usage-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/benefits-usage.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-checkout-runtime-fixture.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-concurrency-barrier.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-concurrency-runtime.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-evidence-fingerprint.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-fresh-neon.test.ts | Testes e fixtures | 1 |
| tests/unit/cashback-sale-close-migration.test.ts | Testes e fixtures | 1 |
| tests/unit/checkout-finalization-recovery.test.ts | Testes e fixtures | 1 |
| tests/unit/company-location-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-agenda.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-details-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-details-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-details.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-modal-viewport.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-modal.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-relationship.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-schema.test.ts | Testes e fixtures | 1 |
| tests/unit/customer-services.test.ts | Testes e fixtures | 1 |
| tests/unit/professional-agenda-visibility.test.ts | Testes e fixtures | 1 |
| tests/unit/professional-management.test.ts | Testes e fixtures | 1 |
| tests/unit/professionals-team.test.ts | Testes e fixtures | 1 |
| tests/unit/sidebar-navigation-active.test.ts | Testes e fixtures | 1 |
| tests/unit/tenant-timezone-ui.test.ts | Testes e fixtures | 1 |
| tests/unit/tenant-timezone.test.ts | Testes e fixtures | 1 |

Lista staged: vazia. Arquivos excluídos dentre os 326 por segurança: nenhum. Exclusões preventivas fora do conjunto: .env*, caches, binários, chaves, logs, dumps e temporários. Relatórios/inventários definitivos preservados.

## Exceção de whitespace da migration aplicada

A migration `prisma/migrations/20261128120000_cashback_checkout/migration.sql` deve permanecer byte a byte preservada: SHA-256 `651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac`, correspondente ao checksum aplicado e ao inventário local. O `blank-at-eof` conhecido na linha 500 não representa erro SQL e não deve ser corrigido após a aplicação. Não normalizar encoding ou finais de linha.

Nas validações futuras de whitespace, excluir somente esse caminho, mantendo todas as demais verificações:

```powershell
git diff --cached --check -- . ':(exclude)prisma/migrations/20261128120000_cashback_checkout/migration.sql'
```

Executar também `git diff --cached --check` completo para confirmar que a única ocorrência restante é `migration.sql:500: new blank line at EOF.`. Esta exceção não dispensa hashes, testes, TypeScript, lint ou as demais auditorias do índice. A linha excedente do teste opt-in foi removida isoladamente; a migration permanece no primeiro grupo staged. Este registro permanece unstaged, reservado ao segundo commit de documentação.

## Exact migration bytes and staged attributes (300 files)

The first commit now includes .gitattributes as file 300 to preserve the registered checksums of eight applied CRLF migrations. Each rule uses one exact migration path with -text whitespace=cr-at-eol; the two LF migrations receive no rule. No Git configuration is changed. The 29 second-commit documents remain unstaged.

The two JSON fixtures tests/fixtures/agenda-migrations-before-inheritance.json and tests/fixtures/cashback-checkout-migrations-before.json differ only by CRLF-to-LF normalization. Their parsed objects, values and stored SQL hashes are identical. Consumers import JSON objects and hash the referenced SQL migrations, not these JSON file bytes; therefore fixture bytes are not contractual. Their existing normalized index blobs are accepted without -text rules or restaging.

The applied cashback migration retains its known blank-at-eof on line 500; no SQL bytes may be rewritten to fix whitespace.
