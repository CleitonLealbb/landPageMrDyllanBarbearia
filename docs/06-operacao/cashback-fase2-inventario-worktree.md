# Inventário do worktree após a execução do cenário 8

Data: 08/12/2026. Branch: `feat/agenda-operacional`; HEAD: `f7e3fb9`.

Este inventário lista todo o trabalho acumulado, inclusive Agenda, Clientes e Checkout; não atribui todas as alterações ao cashback nem à execução atual. `??` significa não rastreado; ` M` significa modificado e não staged. Nenhum commit ou push foi realizado.

Nesta execução, somente documentação operacional e inventário foram escritos:

- `docs/06-operacao/beneficios-fase2-checkout.md`
- `docs/06-operacao/cashback-validacao-neon-vazio.md`
- `docs/06-operacao/cashback-fase2-inventario-worktree.md`
- `docs/06-operacao/cashback-fase2-cenario8-resultado.md`
- `docs/06-operacao/cashback-fase2-cenario8-inventario.json`

Produção, schema, migrations, testes, dependências e `.env` não foram editados durante a execução. Os testes ampliados já estavam preparados e foram executados sem alteração.

Resultado PostgreSQL: **FAIL**, uma execução, 64 registros retidos no tenant exclusivo; [resultado completo](cashback-fase2-cenario8-resultado.md) e [inventário por tabela](cashback-fase2-cenario8-inventario.json).

| Grupo | Arquivos |
| --- | ---: |
| Produção e scripts | 168 |
| Schema (alteração preexistente preservada) | 1 |
| Migrations | 10 |
| Testes | 113 |
| Documentação | 19 |
| Outros | 0 |
| Total | 311 |

## Produção e scripts

- `??` `scripts/cashback-fresh-neon.mjs`
- `??` `src/app/api/agenda/appointments/preview/route.ts`
- `??` `src/app/api/agenda/calendars/[id]/publish/route.ts`
- `??` `src/app/api/agenda/calendars/[id]/route.ts`
- `??` `src/app/api/agenda/calendars/professionals/[id]/inherit/route.ts`
- `??` `src/app/api/agenda/calendars/route.ts`
- `??` `src/app/api/agenda/local-time/route.ts`
- `??` `src/app/api/benefits/cashback/policies/[id]/publish/route.ts`
- `??` `src/app/api/benefits/cashback/policies/route.ts`
- `??` `src/app/api/benefits/cashback/preview/route.ts`
- `??` `src/app/api/checkout/sales/[id]/cashback/route.ts`
- `??` `src/app/api/company/location/preview/route.ts`
- `??` `src/app/api/company/location/route.ts`
- `??` `src/app/api/customers/[id]/benefits/grants/route.ts`
- `??` `src/app/api/customers/[id]/benefits/lots/[lotId]/expire/route.ts`
- `??` `src/app/api/customers/[id]/benefits/route.ts`
- `??` `src/app/api/customers/[id]/route.ts`
- `??` `src/app/api/customers/route.ts`
- `??` `src/app/api/customers/search/route.ts`
- `??` `src/app/api/professionals/identity/route.ts`
- ` M` `src/app/api/professionals/route.ts`
- `??` `src/app/dashboard/configuracoes/beneficios/page.tsx`
- `??` `src/app/dashboard/configuracoes/horarios-agenda/page.tsx`
- ` M` `src/app/dashboard/page.tsx`
- ` M` `src/components/layout/nav-main.tsx`
- ` M` `src/components/layout/nav-secondary.tsx`
- ` M` `src/components/ui/card.tsx`
- ` M` `src/components/ui/dialog.tsx`
- ` M` `src/components/views/agenda-views.tsx`
- ` M` `src/components/views/perfil-empresa-views.tsx`
- `??` `src/features/agenda/appointment-appearance.ts`
- `??` `src/features/agenda/appointment-checkout.ts`
- `??` `src/features/agenda/appointment-lanes.ts`
- `??` `src/features/agenda/calendars/calendar-manager.tsx`
- `??` `src/features/agenda/calendars/compact-week.tsx`
- `??` `src/features/agenda/calendars/draft-session.ts`
- `??` `src/features/agenda/calendars/exceptions-editor.tsx`
- `??` `src/features/agenda/calendars/inheritance-dialog.tsx`
- `??` `src/features/agenda/calendars/operating-controller.ts`
- `??` `src/features/agenda/calendars/operating-dialogs.tsx`
- `??` `src/features/agenda/calendars/operating-helpers.ts`
- `??` `src/features/agenda/calendars/operating-history.tsx`
- `??` `src/features/agenda/calendars/operating-hours-screen.tsx`
- `??` `src/features/agenda/calendars/operating-summary.tsx`
- `??` `src/features/agenda/calendars/operating-types.ts`
- `??` `src/features/agenda/calendars/professional-hours.tsx`
- `??` `src/features/agenda/calendars/types.ts`
- `??` `src/features/agenda/calendars/week-editor.tsx`
- `??` `src/features/agenda/components/agenda-grid.tsx`
- `??` `src/features/agenda/components/agenda-list.tsx`
- `??` `src/features/agenda/components/agenda-screen.tsx`
- `??` `src/features/agenda/components/agenda.module.css`
- `??` `src/features/agenda/components/appointment-card.tsx`
- `??` `src/features/agenda/components/appointment-catalog.tsx`
- `??` `src/features/agenda/components/appointment-customer.tsx`
- `??` `src/features/agenda/components/appointment-form.tsx`
- `??` `src/features/agenda/components/appointment-status.module.css`
- `??` `src/features/agenda/components/block-form.tsx`
- `??` `src/features/agenda/components/civil-time-choice.tsx`
- `??` `src/features/agenda/components/details.tsx`
- `??` `src/features/agenda/components/feedback.tsx`
- `??` `src/features/agenda/components/overlap-confirmation.tsx`
- `??` `src/features/agenda/components/pending-appointment.tsx`
- `??` `src/features/agenda/components/register-customer.tsx`
- `??` `src/features/agenda/components/toolbar.tsx`
- `??` `src/features/agenda/controller.ts`
- `??` `src/features/agenda/current-time.ts`
- `??` `src/features/agenda/grid-geometry.ts`
- `??` `src/features/agenda/helpers.ts`
- `??` `src/features/agenda/http.ts`
- `??` `src/features/agenda/overlap-contract.ts`
- `??` `src/features/agenda/pending-presentation.ts`
- `??` `src/features/agenda/reconciliation.ts`
- `??` `src/features/agenda/types.ts`
- `??` `src/features/agenda/use-cancellation-close.ts`
- `??` `src/features/benefits/api.ts`
- `??` `src/features/benefits/components/customer-benefits.tsx`
- `??` `src/features/benefits/components/policy-fields.tsx`
- `??` `src/features/benefits/components/policy-settings.tsx`
- `??` `src/features/benefits/components/policy-simulation.tsx`
- `??` `src/features/benefits/components/policy-usage.tsx`
- `??` `src/features/benefits/policy-form.ts`
- `??` `src/features/checkout/cashback.ts`
- ` M` `src/features/checkout/components/cash-panel.tsx`
- `??` `src/features/checkout/components/cashback-panel.tsx`
- ` M` `src/features/checkout/components/checkout-screen.tsx`
- ` M` `src/features/checkout/components/payments.tsx`
- ` M` `src/features/checkout/components/receipt.tsx`
- ` M` `src/features/checkout/controller.ts`
- ` M` `src/features/checkout/types.ts`
- `??` `src/features/company/company-profile.tsx`
- `??` `src/features/company/location-fields.tsx`
- `??` `src/features/company/location-selection.ts`
- `??` `src/features/customers/api.ts`
- `??` `src/features/customers/components/customer-additional-fields.tsx`
- `??` `src/features/customers/components/customer-cpf-field.tsx`
- `??` `src/features/customers/components/customer-form-dialog.tsx`
- `??` `src/features/customers/components/customer-form.module.css`
- `??` `src/features/customers/components/customer-relationship.tsx`
- ` M` `src/features/customers/components/customer-view.tsx`
- `??` `src/features/customers/cpf.ts`
- `??` `src/features/customers/form.ts`
- `??` `src/features/customers/relationship.ts`
- `??` `src/features/customers/types.ts`
- `??` `src/features/customers/use-dialog-viewport.ts`
- ` M` `src/features/professionals/components/professionals-top.tsx`
- ` M` `src/features/professionals/components/professionals-view.tsx`
- `??` `src/features/professionals/team.ts`
- ` M` `src/features/settings/components/settings-view.tsx`
- ` M` `src/features/settings/settings-cards.ts`
- ` M` `src/lib/agenda/appointments.ts`
- ` M` `src/lib/agenda/authorization.ts`
- ` M` `src/lib/agenda/availability.ts`
- `??` `src/lib/agenda/bootstrap-diagnostic.ts`
- `??` `src/lib/agenda/calendar-draft-metadata.ts`
- `??` `src/lib/agenda/calendar-validation.ts`
- `??` `src/lib/agenda/calendars.ts`
- ` M` `src/lib/agenda/checkout.ts`
- ` M` `src/lib/agenda/client.ts`
- `??` `src/lib/agenda/company-location.ts`
- ` M` `src/lib/agenda/dates.ts`
- ` M` `src/lib/agenda/errors.ts`
- ` M` `src/lib/agenda/factory.ts`
- ` M` `src/lib/agenda/foundation.ts`
- ` M` `src/lib/agenda/http.ts`
- `??` `src/lib/agenda/local-time.ts`
- `??` `src/lib/agenda/overlap-availability.ts`
- `??` `src/lib/agenda/overlap.ts`
- ` M` `src/lib/agenda/presentation.ts`
- `??` `src/lib/agenda/preview.ts`
- ` M` `src/lib/agenda/production.ts`
- ` M` `src/lib/agenda/queries.ts`
- ` M` `src/lib/agenda/snapshots.ts`
- ` M` `src/lib/agenda/transaction.ts`
- ` M` `src/lib/agenda/validation.ts`
- `??` `src/lib/benefits/calculations.ts`
- `??` `src/lib/benefits/checkout-calculations.ts`
- `??` `src/lib/benefits/checkout.ts`
- `??` `src/lib/benefits/client.ts`
- `??` `src/lib/benefits/http.ts`
- `??` `src/lib/benefits/services.ts`
- `??` `src/lib/benefits/transaction.ts`
- `??` `src/lib/benefits/validation.ts`
- `??` `src/lib/brazil-states.ts`
- ` M` `src/lib/checkout/bootstrap.ts`
- ` M` `src/lib/checkout/cancellation.ts`
- ` M` `src/lib/checkout/client.ts`
- ` M` `src/lib/checkout/factory.ts`
- ` M` `src/lib/checkout/finalization.ts`
- ` M` `src/lib/checkout/history.ts`
- ` M` `src/lib/checkout/presentation.ts`
- ` M` `src/lib/checkout/production.ts`
- ` M` `src/lib/checkout/sales.ts`
- ` M` `src/lib/checkout/validation.ts`
- `??` `src/lib/customers/details.ts`
- `??` `src/lib/customers/http.ts`
- `??` `src/lib/customers/profile.ts`
- `??` `src/lib/customers/retry.ts`
- `??` `src/lib/customers/search.ts`
- `??` `src/lib/customers/services.ts`
- `??` `src/lib/customers/validation.ts`
- `??` `src/lib/operational-timezones.ts`
- ` M` `src/lib/permissions.ts`
- `??` `src/lib/professionals/diagnostic.ts`
- `??` `src/lib/professionals/http.ts`
- `??` `src/lib/professionals/management.ts`
- `??` `src/lib/professionals/request.ts`
- `??` `src/lib/tenant-location.ts`

## Schema (alteração preexistente preservada)

- ` M` `prisma/schema.prisma`

## Migrations

- `??` `prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql`
- `??` `prisma/migrations/20261104120000_agenda_professional_calendar_inheritance/migration.sql`
- `??` `prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql`
- `??` `prisma/migrations/20261124120000_customer_admin_profile/migration.sql`
- `??` `prisma/migrations/20261125120000_customer_administrative_details/migration.sql`
- `??` `prisma/migrations/20261126120000_customer_cashback_foundation/migration.sql`
- `??` `prisma/migrations/20261127120000_cashback_usage_scope/migration.sql`
- `??` `prisma/migrations/20261128120000_cashback_checkout/migration.sql`
- `??` `prisma/migrations/20261204120000_cashback_guard_alias_disambiguation/migration.sql`
- `??` `prisma/migrations/20261204130000_cashback_sale_close_current_state/migration.sql`

## Testes

- `??` `tests/fixtures/agenda-migrations-before-c1.json`
- `??` `tests/fixtures/agenda-migrations-before-inheritance.json`
- `??` `tests/fixtures/benefits-migrations-before.json`
- `??` `tests/fixtures/cashback-checkout-migrations-before.json`
- `??` `tests/fixtures/cashback-usage-migrations-before.json`
- `??` `tests/fixtures/customer-migrations-before-details.json`
- `??` `tests/integration/agenda-calendars-postgres.test.ts`
- `??` `tests/integration/agenda-inheritance-postgres.test.ts`
- `??` `tests/integration/agenda-overlap-postgres.test.ts`
- `??` `tests/integration/benefits-checkout-concurrency-postgres.test.ts`
- `??` `tests/integration/benefits-checkout-postgres.test.ts`
- `??` `tests/integration/benefits-postgres.test.ts`
- `??` `tests/integration/cashback-checkout-runtime.ts`
- `??` `tests/integration/cashback-concurrency-barrier.ts`
- `??` `tests/integration/cashback-concurrency-observer.ts`
- `??` `tests/routes/agenda-bootstrap-diagnostic.test.ts`
- `??` `tests/routes/agenda-calendars.test.ts`
- `??` `tests/routes/agenda-inheritance.test.ts`
- `??` `tests/routes/agenda-overlap.test.ts`
- `??` `tests/routes/agenda-preview.test.ts`
- ` M` `tests/routes/agenda.test.ts`
- `??` `tests/routes/benefits.test.ts`
- ` M` `tests/routes/checkout-bootstrap.test.ts`
- `??` `tests/routes/checkout-cashback.test.ts`
- ` M` `tests/routes/checkout-history.test.ts`
- `??` `tests/routes/company-location.test.ts`
- `??` `tests/routes/customers.test.ts`
- `??` `tests/routes/professionals-link.test.ts`
- `??` `tests/routes/professionals-request.test.ts`
- ` M` `tests/routes/professionals.test.ts`
- `??` `tests/setup/agenda-interface.ts`
- ` M` `tests/setup/agenda.ts`
- `??` `tests/setup/benefits.ts`
- ` M` `tests/setup/checkout.ts`
- `??` `tests/setup/operating-hours.ts`
- ` M` `tests/setup/prisma-mock.ts`
- `??` `tests/unit/agenda-appointment-appearance.test.ts`
- `??` `tests/unit/agenda-appointment-card.test.ts`
- `??` `tests/unit/agenda-appointment-panel.test.ts`
- ` M` `tests/unit/agenda-availability-blocks.test.ts`
- `??` `tests/unit/agenda-background-refresh.test.ts`
- ` M` `tests/unit/agenda-barber-migration.test.ts`
- `??` `tests/unit/agenda-calendar-draft-metadata.test.ts`
- `??` `tests/unit/agenda-calendar-migration.test.ts`
- `??` `tests/unit/agenda-calendar-ui.test.ts`
- `??` `tests/unit/agenda-calendars.test.ts`
- `??` `tests/unit/agenda-cancellation-close.test.ts`
- `??` `tests/unit/agenda-checkout-actions.test.ts`
- `??` `tests/unit/agenda-create-ui-complement.test.ts`
- `??` `tests/unit/agenda-current-time.test.ts`
- `??` `tests/unit/agenda-draft-selection.test.ts`
- `??` `tests/unit/agenda-edit-reason.test.ts`
- `??` `tests/unit/agenda-grid-presentation.test.ts`
- `??` `tests/unit/agenda-grid-scroll.test.ts`
- `??` `tests/unit/agenda-grid-selection.test.ts`
- `??` `tests/unit/agenda-history-navigation.test.ts`
- `??` `tests/unit/agenda-inheritance-migration.test.ts`
- `??` `tests/unit/agenda-inheritance-ui.test.ts`
- `??` `tests/unit/agenda-inheritance.test.ts`
- `??` `tests/unit/agenda-interface.test.ts`
- `??` `tests/unit/agenda-operating-hours.test.ts`
- `??` `tests/unit/agenda-overlap-confirmation-flow.test.ts`
- `??` `tests/unit/agenda-overlap-interface.test.ts`
- `??` `tests/unit/agenda-overlap-migration.test.ts`
- `??` `tests/unit/agenda-overlap.test.ts`
- `??` `tests/unit/agenda-preview.test.ts`
- ` M` `tests/unit/agenda-schema.test.ts`
- `??` `tests/unit/agenda-view-selector.test.ts`
- `??` `tests/unit/benefits-calculations.test.ts`
- `??` `tests/unit/benefits-checkout-calculations.test.ts`
- `??` `tests/unit/benefits-checkout-interface.test.ts`
- `??` `tests/unit/benefits-checkout-schema.test.ts`
- `??` `tests/unit/benefits-checkout-services.test.ts`
- `??` `tests/unit/benefits-interface.test.ts`
- `??` `tests/unit/benefits-policy-form.test.ts`
- `??` `tests/unit/benefits-schema.test.ts`
- `??` `tests/unit/benefits-services.test.ts`
- `??` `tests/unit/benefits-settings-flow.test.ts`
- `??` `tests/unit/benefits-usage-migration.test.ts`
- `??` `tests/unit/benefits-usage.test.ts`
- `??` `tests/unit/cashback-checkout-runtime-fixture.test.ts`
- `??` `tests/unit/cashback-concurrency-barrier.test.ts`
- `??` `tests/unit/cashback-concurrency-runtime.test.ts`
- `??` `tests/unit/cashback-fresh-neon.test.ts`
- `??` `tests/unit/cashback-sale-close-migration.test.ts`
- ` M` `tests/unit/checkout-domain.test.ts`
- ` M` `tests/unit/checkout-edit-interface.test.ts`
- ` M` `tests/unit/checkout-foundation-schema.test.ts`
- ` M` `tests/unit/checkout-history-interface.test.ts`
- ` M` `tests/unit/checkout-history-operations.test.ts`
- ` M` `tests/unit/checkout-interface.test.ts`
- ` M` `tests/unit/checkout-payment-controller.test.ts`
- ` M` `tests/unit/checkout-payment-ui.test.ts`
- ` M` `tests/unit/checkout-register-interface.test.ts`
- `??` `tests/unit/company-location-ui.test.ts`
- `??` `tests/unit/customer-agenda.test.ts`
- `??` `tests/unit/customer-details-schema.test.ts`
- `??` `tests/unit/customer-details-ui.test.ts`
- `??` `tests/unit/customer-details.test.ts`
- `??` `tests/unit/customer-modal-viewport.test.ts`
- `??` `tests/unit/customer-modal.test.ts`
- `??` `tests/unit/customer-relationship.test.ts`
- `??` `tests/unit/customer-schema.test.ts`
- `??` `tests/unit/customer-services.test.ts`
- ` M` `tests/unit/owner-professional-link-schema.test.ts`
- `??` `tests/unit/professional-agenda-visibility.test.ts`
- `??` `tests/unit/professional-management.test.ts`
- `??` `tests/unit/professionals-team.test.ts`
- ` M` `tests/unit/service-packages-schema.test.ts`
- ` M` `tests/unit/settings-cards.test.ts`
- `??` `tests/unit/sidebar-navigation-active.test.ts`
- `??` `tests/unit/tenant-timezone-ui.test.ts`
- `??` `tests/unit/tenant-timezone.test.ts`

## Documentação

- ` M` `docs/05-api/agenda.md`
- `??` `docs/06-operacao/agenda-c1-entrega.md`
- `??` `docs/06-operacao/agenda-c2-atendimento.md`
- `??` `docs/06-operacao/agenda-c2-interface.md`
- `??` `docs/06-operacao/agenda-encaixe-autorizado.md`
- `??` `docs/06-operacao/agenda-linha-horario-atual.md`
- `??` `docs/06-operacao/agenda-rascunhos-deterministicos.md`
- `??` `docs/06-operacao/agenda-retorno-horario-geral.md`
- `??` `docs/06-operacao/beneficios-fase1.md`
- `??` `docs/06-operacao/beneficios-fase2-checkout.md`
- `??` `docs/06-operacao/beneficios-validade-abrangencia.md`
- `??` `docs/06-operacao/cashback-fase2-cenario8-inventario.json`
- `??` `docs/06-operacao/cashback-fase2-cenario8-resultado.md`
- `??` `docs/06-operacao/cashback-fase2-inventario-worktree.md`
- `??` `docs/06-operacao/cashback-validacao-neon-vazio.md`
- `??` `docs/06-operacao/clientes-administrativos.md`
- `??` `docs/06-operacao/clientes-dados-adicionais.md`
- `??` `docs/06-operacao/fuso-centralizado-barbearia.md`
- `??` `docs/06-operacao/fuso-operacional-confirmado.md`

## Outros

Nenhum.

## Manifesto local das 27 migrations

As aplicações ativas foram conferidas por leitura antes/depois do cenário 8; 27/27 checksums iguais aos arquivos locais. Nenhuma migration foi aplicada ou editada nesta execução.

| Migration | SHA-256 |
| --- | --- |
| `0_init` | `2f7eb28a5c9f560ecb21189bda3f413cc3addc5edb3edd6a0556c34ff3783b91` |
| `20260725021546_canonical_roles_and_session_version` | `1395acf91560f1f0287899b90b47590a977f42481d8b13868698583487b16eb0` |
| `20260806222509_mobile_customer_catalog_foundation` | `a8d008b1caa22af0c866b285b3ff4faed69e8a1e432c4c460f120f86b08aa4a3` |
| `20260813010000_service_categories` | `95d7a3b1568b816d04a1737252e7c0894833fea172d9ee9882d736b12077f67f` |
| `20260813020000_link_owner_professional_profile` | `126bbfe13046df1ab7f83d5c09d27a1941a264a70f2977caee3d83898e4f26f0` |
| `20260814010000_service_packages` | `7792e6209e3419b96e4ae396f6329ea37157991323397dcf429b3c4eb3fe5239` |
| `20260814020000_service_package_duration` | `5fb44a2483170956feca9f7162e92a0af4972db23a1a985585df5696df029313` |
| `20260924_add_tv_media` | `aa9266ce43b61d7492db5ae6f4388668f5022b7a2ef443e20e5e4fa3bc76da9f` |
| `20260929_add_tv_media_duration` | `f4fb18a98535dafb2398325b54572addfa85d44add1554fc79eadd675ef037e8` |
| `20261022120000_checkout_pdv_foundation` | `b40706bafc64c50961fbc3145aa4cb871638e1c5dd0039ed3db7c415aad8a38f` |
| `20261022130000_checkout_duration_snapshots` | `b2fa0455fcab9d52be76beed0b5d49c862045fdeecf5a041db585dcaa9f1352b` |
| `20261024160000_checkout_sale_voided_enum` | `4ba7dce976ebaa6425db45360b0da7997be2c5d6e95d0f1c40b27891f362710e` |
| `20261024160100_checkout_sale_voided_guards` | `bf89772de2b1108a6edacdcf984416152dbc5dc681447fec06b1953274817d61` |
| `20261024170000_checkout_pending_snapshots` | `3d7d0d2c1656bf226e12ea812eee90afc5991a5d1b29b34b7a9b747a9996a008` |
| `20261029120000_agenda_foundation` | `e628922588460cb5a988e72d545990ee4169814200b1378e877ea3f1c44c366e` |
| `20261029120100_agenda_checkout_links` | `e5cbb42f39e025b23e92e1fc2d4b109a5cf205835cb6ba6a2529b3d13d30d24c` |
| `20261030120000_agenda_barber_self_booking` | `6fbfda14a087189d7eae5145a1c6a80f0090cbad3a017764de225ae9a64a4937` |
| `20261103120000_agenda_calendar_publication` | `622a180afabcfd007093d9dd4e74f08e848f58155705e92f91a47e64e89bb782` |
| `20261104120000_agenda_professional_calendar_inheritance` | `da0fc5d6c457c4d97aa086945f2208363728512eae361073e877513cf9dcc312` |
| `20261112120000_agenda_authorized_overlap` | `a19306dfdc1b8d5d45eec79fbedab97e6eb640189914d018910808a754b1da37` |
| `20261124120000_customer_admin_profile` | `78d3852842fa2aa80cbf23ee63970e8be16b2ac6de3cf3bd3d4360ab1633882b` |
| `20261125120000_customer_administrative_details` | `e1bce315ceb5d8347a3e4d9d05fbae1d6583c23b44a874454de9916edc16bf7f` |
| `20261126120000_customer_cashback_foundation` | `0680a41ca2c183aa44f98c4553877a5034fd1f020c125f7c18a22cdd1a94e06d` |
| `20261127120000_cashback_usage_scope` | `febdae0e738528105d6ea9ce5a5655755339c49e76bfcf67b3c63eb78d84f5a9` |
| `20261128120000_cashback_checkout` | `651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac` |
| `20261204120000_cashback_guard_alias_disambiguation` | `b75c4dc4534821690630ea1001a2d2c3e6304dfcf84e3765e168545d9f2b2583` |
| `20261204130000_cashback_sale_close_current_state` | `bebc747184aa2e0bc1ba235a9175bce5b22c670b5fc5a51a2d941f2e54c6336a` |
