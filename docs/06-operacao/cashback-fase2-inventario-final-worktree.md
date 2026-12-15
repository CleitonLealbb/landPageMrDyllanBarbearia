# Invent?rio final do worktree ? Cashback Fase 2

Data: 09/12/2026. Branch: `feat/agenda-operacional`; HEAD: `f7e3fb9b86345de46a360317b87004b69ddd98cc`.

**326 arquivos acumulados; 0 staged.** Este invent?rio inclui Agenda, Clientes, Checkout e outras altera??es anteriores. N?o atribui todos os arquivos ao cashback. Nenhum trabalho foi revertido e nenhum commit ou push foi feito.

## Altera??es desta consolida??o

Somente estes cinco documentos foram acrescentados/atualizados, al?m da remo??o dos tempor?rios pr?prios de valida??o:

- docs/06-operacao/beneficios-fase2-checkout.md
- docs/06-operacao/cashback-fase2-entrega-final.md
- docs/06-operacao/cashback-fase2-validacao-local-final.json
- docs/06-operacao/cashback-fase2-inventario-final-worktree.md
- docs/06-operacao/cashback-fase2-inventario-final-worktree.json

Produ??o, testes, scripts, schema, 27 migrations, depend?ncias e .env/.env.local foram preservados byte a byte em rela??o ao in?cio da consolida??o. O schema est? modificado em rela??o ao HEAD por trabalho anterior; isso foi preservado. Artefatos ignorados do Prisma Client/build foram regenerados normalmente.

## Totais por grupo

| Grupo | Arquivos |
| --- | ---: |
| Produ??o | 168 |
| Testes | 117 |
| Migrations | 10 |
| Schema preexistente | 1 |
| Documenta??o | 29 |
| Scripts | 1 |
| Configura??o / outros | 0 |

Status: ?? n?o rastreado; espa?o + M modificado fora do index. A lista staged ? vazia. Nenhum git add foi executado.

## Produ??o (168)

| Status | Arquivo | Staged |
| --- | --- | --- |
| `??` | src/app/api/agenda/appointments/preview/route.ts | N?o |
| `??` | src/app/api/agenda/calendars/[id]/publish/route.ts | N?o |
| `??` | src/app/api/agenda/calendars/[id]/route.ts | N?o |
| `??` | src/app/api/agenda/calendars/professionals/[id]/inherit/route.ts | N?o |
| `??` | src/app/api/agenda/calendars/route.ts | N?o |
| `??` | src/app/api/agenda/local-time/route.ts | N?o |
| `??` | src/app/api/benefits/cashback/policies/[id]/publish/route.ts | N?o |
| `??` | src/app/api/benefits/cashback/policies/route.ts | N?o |
| `??` | src/app/api/benefits/cashback/preview/route.ts | N?o |
| `??` | src/app/api/checkout/sales/[id]/cashback/route.ts | N?o |
| `??` | src/app/api/company/location/preview/route.ts | N?o |
| `??` | src/app/api/company/location/route.ts | N?o |
| `??` | src/app/api/customers/[id]/benefits/grants/route.ts | N?o |
| `??` | src/app/api/customers/[id]/benefits/lots/[lotId]/expire/route.ts | N?o |
| `??` | src/app/api/customers/[id]/benefits/route.ts | N?o |
| `??` | src/app/api/customers/[id]/route.ts | N?o |
| `??` | src/app/api/customers/route.ts | N?o |
| `??` | src/app/api/customers/search/route.ts | N?o |
| `??` | src/app/api/professionals/identity/route.ts | N?o |
| ` M` | src/app/api/professionals/route.ts | N?o |
| `??` | src/app/dashboard/configuracoes/beneficios/page.tsx | N?o |
| `??` | src/app/dashboard/configuracoes/horarios-agenda/page.tsx | N?o |
| ` M` | src/app/dashboard/page.tsx | N?o |
| ` M` | src/components/layout/nav-main.tsx | N?o |
| ` M` | src/components/layout/nav-secondary.tsx | N?o |
| ` M` | src/components/ui/card.tsx | N?o |
| ` M` | src/components/ui/dialog.tsx | N?o |
| ` M` | src/components/views/agenda-views.tsx | N?o |
| ` M` | src/components/views/perfil-empresa-views.tsx | N?o |
| `??` | src/features/agenda/appointment-appearance.ts | N?o |
| `??` | src/features/agenda/appointment-checkout.ts | N?o |
| `??` | src/features/agenda/appointment-lanes.ts | N?o |
| `??` | src/features/agenda/calendars/calendar-manager.tsx | N?o |
| `??` | src/features/agenda/calendars/compact-week.tsx | N?o |
| `??` | src/features/agenda/calendars/draft-session.ts | N?o |
| `??` | src/features/agenda/calendars/exceptions-editor.tsx | N?o |
| `??` | src/features/agenda/calendars/inheritance-dialog.tsx | N?o |
| `??` | src/features/agenda/calendars/operating-controller.ts | N?o |
| `??` | src/features/agenda/calendars/operating-dialogs.tsx | N?o |
| `??` | src/features/agenda/calendars/operating-helpers.ts | N?o |
| `??` | src/features/agenda/calendars/operating-history.tsx | N?o |
| `??` | src/features/agenda/calendars/operating-hours-screen.tsx | N?o |
| `??` | src/features/agenda/calendars/operating-summary.tsx | N?o |
| `??` | src/features/agenda/calendars/operating-types.ts | N?o |
| `??` | src/features/agenda/calendars/professional-hours.tsx | N?o |
| `??` | src/features/agenda/calendars/types.ts | N?o |
| `??` | src/features/agenda/calendars/week-editor.tsx | N?o |
| `??` | src/features/agenda/components/agenda-grid.tsx | N?o |
| `??` | src/features/agenda/components/agenda-list.tsx | N?o |
| `??` | src/features/agenda/components/agenda-screen.tsx | N?o |
| `??` | src/features/agenda/components/agenda.module.css | N?o |
| `??` | src/features/agenda/components/appointment-card.tsx | N?o |
| `??` | src/features/agenda/components/appointment-catalog.tsx | N?o |
| `??` | src/features/agenda/components/appointment-customer.tsx | N?o |
| `??` | src/features/agenda/components/appointment-form.tsx | N?o |
| `??` | src/features/agenda/components/appointment-status.module.css | N?o |
| `??` | src/features/agenda/components/block-form.tsx | N?o |
| `??` | src/features/agenda/components/civil-time-choice.tsx | N?o |
| `??` | src/features/agenda/components/details.tsx | N?o |
| `??` | src/features/agenda/components/feedback.tsx | N?o |
| `??` | src/features/agenda/components/overlap-confirmation.tsx | N?o |
| `??` | src/features/agenda/components/pending-appointment.tsx | N?o |
| `??` | src/features/agenda/components/register-customer.tsx | N?o |
| `??` | src/features/agenda/components/toolbar.tsx | N?o |
| `??` | src/features/agenda/controller.ts | N?o |
| `??` | src/features/agenda/current-time.ts | N?o |
| `??` | src/features/agenda/grid-geometry.ts | N?o |
| `??` | src/features/agenda/helpers.ts | N?o |
| `??` | src/features/agenda/http.ts | N?o |
| `??` | src/features/agenda/overlap-contract.ts | N?o |
| `??` | src/features/agenda/pending-presentation.ts | N?o |
| `??` | src/features/agenda/reconciliation.ts | N?o |
| `??` | src/features/agenda/types.ts | N?o |
| `??` | src/features/agenda/use-cancellation-close.ts | N?o |
| `??` | src/features/benefits/api.ts | N?o |
| `??` | src/features/benefits/components/customer-benefits.tsx | N?o |
| `??` | src/features/benefits/components/policy-fields.tsx | N?o |
| `??` | src/features/benefits/components/policy-settings.tsx | N?o |
| `??` | src/features/benefits/components/policy-simulation.tsx | N?o |
| `??` | src/features/benefits/components/policy-usage.tsx | N?o |
| `??` | src/features/benefits/policy-form.ts | N?o |
| `??` | src/features/checkout/cashback.ts | N?o |
| ` M` | src/features/checkout/components/cash-panel.tsx | N?o |
| `??` | src/features/checkout/components/cashback-panel.tsx | N?o |
| ` M` | src/features/checkout/components/checkout-screen.tsx | N?o |
| ` M` | src/features/checkout/components/payments.tsx | N?o |
| ` M` | src/features/checkout/components/receipt.tsx | N?o |
| ` M` | src/features/checkout/controller.ts | N?o |
| ` M` | src/features/checkout/types.ts | N?o |
| `??` | src/features/company/company-profile.tsx | N?o |
| `??` | src/features/company/location-fields.tsx | N?o |
| `??` | src/features/company/location-selection.ts | N?o |
| `??` | src/features/customers/api.ts | N?o |
| `??` | src/features/customers/components/customer-additional-fields.tsx | N?o |
| `??` | src/features/customers/components/customer-cpf-field.tsx | N?o |
| `??` | src/features/customers/components/customer-form-dialog.tsx | N?o |
| `??` | src/features/customers/components/customer-form.module.css | N?o |
| `??` | src/features/customers/components/customer-relationship.tsx | N?o |
| ` M` | src/features/customers/components/customer-view.tsx | N?o |
| `??` | src/features/customers/cpf.ts | N?o |
| `??` | src/features/customers/form.ts | N?o |
| `??` | src/features/customers/relationship.ts | N?o |
| `??` | src/features/customers/types.ts | N?o |
| `??` | src/features/customers/use-dialog-viewport.ts | N?o |
| ` M` | src/features/professionals/components/professionals-top.tsx | N?o |
| ` M` | src/features/professionals/components/professionals-view.tsx | N?o |
| `??` | src/features/professionals/team.ts | N?o |
| ` M` | src/features/settings/components/settings-view.tsx | N?o |
| ` M` | src/features/settings/settings-cards.ts | N?o |
| ` M` | src/lib/agenda/appointments.ts | N?o |
| ` M` | src/lib/agenda/authorization.ts | N?o |
| ` M` | src/lib/agenda/availability.ts | N?o |
| `??` | src/lib/agenda/bootstrap-diagnostic.ts | N?o |
| `??` | src/lib/agenda/calendar-draft-metadata.ts | N?o |
| `??` | src/lib/agenda/calendar-validation.ts | N?o |
| `??` | src/lib/agenda/calendars.ts | N?o |
| ` M` | src/lib/agenda/checkout.ts | N?o |
| ` M` | src/lib/agenda/client.ts | N?o |
| `??` | src/lib/agenda/company-location.ts | N?o |
| ` M` | src/lib/agenda/dates.ts | N?o |
| ` M` | src/lib/agenda/errors.ts | N?o |
| ` M` | src/lib/agenda/factory.ts | N?o |
| ` M` | src/lib/agenda/foundation.ts | N?o |
| ` M` | src/lib/agenda/http.ts | N?o |
| `??` | src/lib/agenda/local-time.ts | N?o |
| `??` | src/lib/agenda/overlap-availability.ts | N?o |
| `??` | src/lib/agenda/overlap.ts | N?o |
| ` M` | src/lib/agenda/presentation.ts | N?o |
| `??` | src/lib/agenda/preview.ts | N?o |
| ` M` | src/lib/agenda/production.ts | N?o |
| ` M` | src/lib/agenda/queries.ts | N?o |
| ` M` | src/lib/agenda/snapshots.ts | N?o |
| ` M` | src/lib/agenda/transaction.ts | N?o |
| ` M` | src/lib/agenda/validation.ts | N?o |
| `??` | src/lib/benefits/calculations.ts | N?o |
| `??` | src/lib/benefits/checkout-calculations.ts | N?o |
| `??` | src/lib/benefits/checkout.ts | N?o |
| `??` | src/lib/benefits/client.ts | N?o |
| `??` | src/lib/benefits/http.ts | N?o |
| `??` | src/lib/benefits/services.ts | N?o |
| `??` | src/lib/benefits/transaction.ts | N?o |
| `??` | src/lib/benefits/validation.ts | N?o |
| `??` | src/lib/brazil-states.ts | N?o |
| ` M` | src/lib/checkout/bootstrap.ts | N?o |
| ` M` | src/lib/checkout/cancellation.ts | N?o |
| ` M` | src/lib/checkout/client.ts | N?o |
| ` M` | src/lib/checkout/factory.ts | N?o |
| ` M` | src/lib/checkout/finalization.ts | N?o |
| ` M` | src/lib/checkout/history.ts | N?o |
| ` M` | src/lib/checkout/presentation.ts | N?o |
| ` M` | src/lib/checkout/production.ts | N?o |
| ` M` | src/lib/checkout/sales.ts | N?o |
| ` M` | src/lib/checkout/transaction.ts | N?o |
| ` M` | src/lib/checkout/validation.ts | N?o |
| `??` | src/lib/customers/details.ts | N?o |
| `??` | src/lib/customers/http.ts | N?o |
| `??` | src/lib/customers/profile.ts | N?o |
| `??` | src/lib/customers/retry.ts | N?o |
| `??` | src/lib/customers/search.ts | N?o |
| `??` | src/lib/customers/services.ts | N?o |
| `??` | src/lib/customers/validation.ts | N?o |
| `??` | src/lib/operational-timezones.ts | N?o |
| ` M` | src/lib/permissions.ts | N?o |
| `??` | src/lib/professionals/diagnostic.ts | N?o |
| `??` | src/lib/professionals/http.ts | N?o |
| `??` | src/lib/professionals/management.ts | N?o |
| `??` | src/lib/professionals/request.ts | N?o |
| `??` | src/lib/tenant-location.ts | N?o |

## Testes (117)

| Status | Arquivo | Staged |
| --- | --- | --- |
| `??` | tests/fixtures/agenda-migrations-before-c1.json | N?o |
| `??` | tests/fixtures/agenda-migrations-before-inheritance.json | N?o |
| `??` | tests/fixtures/benefits-migrations-before.json | N?o |
| `??` | tests/fixtures/cashback-checkout-migrations-before.json | N?o |
| `??` | tests/fixtures/cashback-usage-migrations-before.json | N?o |
| `??` | tests/fixtures/customer-migrations-before-details.json | N?o |
| `??` | tests/integration/agenda-calendars-postgres.test.ts | N?o |
| `??` | tests/integration/agenda-inheritance-postgres.test.ts | N?o |
| `??` | tests/integration/agenda-overlap-postgres.test.ts | N?o |
| `??` | tests/integration/benefits-checkout-concurrency-postgres.test.ts | N?o |
| `??` | tests/integration/benefits-checkout-postgres.test.ts | N?o |
| `??` | tests/integration/benefits-postgres.test.ts | N?o |
| `??` | tests/integration/cashback-checkout-runtime.ts | N?o |
| `??` | tests/integration/cashback-concurrency-barrier.ts | N?o |
| `??` | tests/integration/cashback-concurrency-observer.ts | N?o |
| `??` | tests/integration/cashback-evidence-fingerprint.ts | N?o |
| `??` | tests/routes/agenda-bootstrap-diagnostic.test.ts | N?o |
| `??` | tests/routes/agenda-calendars.test.ts | N?o |
| `??` | tests/routes/agenda-inheritance.test.ts | N?o |
| `??` | tests/routes/agenda-overlap.test.ts | N?o |
| `??` | tests/routes/agenda-preview.test.ts | N?o |
| ` M` | tests/routes/agenda.test.ts | N?o |
| `??` | tests/routes/benefits.test.ts | N?o |
| ` M` | tests/routes/checkout-bootstrap.test.ts | N?o |
| `??` | tests/routes/checkout-cashback.test.ts | N?o |
| ` M` | tests/routes/checkout-history.test.ts | N?o |
| `??` | tests/routes/company-location.test.ts | N?o |
| `??` | tests/routes/customers.test.ts | N?o |
| `??` | tests/routes/professionals-link.test.ts | N?o |
| `??` | tests/routes/professionals-request.test.ts | N?o |
| ` M` | tests/routes/professionals.test.ts | N?o |
| `??` | tests/setup/agenda-interface.ts | N?o |
| ` M` | tests/setup/agenda.ts | N?o |
| `??` | tests/setup/benefits.ts | N?o |
| ` M` | tests/setup/checkout.ts | N?o |
| `??` | tests/setup/operating-hours.ts | N?o |
| ` M` | tests/setup/prisma-mock.ts | N?o |
| `??` | tests/unit/agenda-appointment-appearance.test.ts | N?o |
| `??` | tests/unit/agenda-appointment-card.test.ts | N?o |
| `??` | tests/unit/agenda-appointment-panel.test.ts | N?o |
| ` M` | tests/unit/agenda-availability-blocks.test.ts | N?o |
| `??` | tests/unit/agenda-background-refresh.test.ts | N?o |
| ` M` | tests/unit/agenda-barber-migration.test.ts | N?o |
| `??` | tests/unit/agenda-calendar-draft-metadata.test.ts | N?o |
| `??` | tests/unit/agenda-calendar-migration.test.ts | N?o |
| `??` | tests/unit/agenda-calendar-ui.test.ts | N?o |
| `??` | tests/unit/agenda-calendars.test.ts | N?o |
| `??` | tests/unit/agenda-cancellation-close.test.ts | N?o |
| `??` | tests/unit/agenda-checkout-actions.test.ts | N?o |
| `??` | tests/unit/agenda-create-ui-complement.test.ts | N?o |
| `??` | tests/unit/agenda-current-time.test.ts | N?o |
| `??` | tests/unit/agenda-draft-selection.test.ts | N?o |
| `??` | tests/unit/agenda-edit-reason.test.ts | N?o |
| `??` | tests/unit/agenda-grid-presentation.test.ts | N?o |
| `??` | tests/unit/agenda-grid-scroll.test.ts | N?o |
| `??` | tests/unit/agenda-grid-selection.test.ts | N?o |
| `??` | tests/unit/agenda-history-navigation.test.ts | N?o |
| `??` | tests/unit/agenda-inheritance-migration.test.ts | N?o |
| `??` | tests/unit/agenda-inheritance-ui.test.ts | N?o |
| `??` | tests/unit/agenda-inheritance.test.ts | N?o |
| `??` | tests/unit/agenda-interface.test.ts | N?o |
| `??` | tests/unit/agenda-operating-hours.test.ts | N?o |
| `??` | tests/unit/agenda-overlap-confirmation-flow.test.ts | N?o |
| `??` | tests/unit/agenda-overlap-interface.test.ts | N?o |
| `??` | tests/unit/agenda-overlap-migration.test.ts | N?o |
| `??` | tests/unit/agenda-overlap.test.ts | N?o |
| `??` | tests/unit/agenda-preview.test.ts | N?o |
| ` M` | tests/unit/agenda-schema.test.ts | N?o |
| `??` | tests/unit/agenda-view-selector.test.ts | N?o |
| `??` | tests/unit/benefits-calculations.test.ts | N?o |
| `??` | tests/unit/benefits-checkout-calculations.test.ts | N?o |
| `??` | tests/unit/benefits-checkout-interface.test.ts | N?o |
| `??` | tests/unit/benefits-checkout-schema.test.ts | N?o |
| `??` | tests/unit/benefits-checkout-services.test.ts | N?o |
| `??` | tests/unit/benefits-interface.test.ts | N?o |
| `??` | tests/unit/benefits-policy-form.test.ts | N?o |
| `??` | tests/unit/benefits-schema.test.ts | N?o |
| `??` | tests/unit/benefits-services.test.ts | N?o |
| `??` | tests/unit/benefits-settings-flow.test.ts | N?o |
| `??` | tests/unit/benefits-usage-migration.test.ts | N?o |
| `??` | tests/unit/benefits-usage.test.ts | N?o |
| `??` | tests/unit/cashback-checkout-runtime-fixture.test.ts | N?o |
| `??` | tests/unit/cashback-concurrency-barrier.test.ts | N?o |
| `??` | tests/unit/cashback-concurrency-runtime.test.ts | N?o |
| `??` | tests/unit/cashback-evidence-fingerprint.test.ts | N?o |
| `??` | tests/unit/cashback-fresh-neon.test.ts | N?o |
| `??` | tests/unit/cashback-sale-close-migration.test.ts | N?o |
| ` M` | tests/unit/checkout-domain.test.ts | N?o |
| ` M` | tests/unit/checkout-edit-interface.test.ts | N?o |
| `??` | tests/unit/checkout-finalization-recovery.test.ts | N?o |
| ` M` | tests/unit/checkout-foundation-schema.test.ts | N?o |
| ` M` | tests/unit/checkout-history-interface.test.ts | N?o |
| ` M` | tests/unit/checkout-history-operations.test.ts | N?o |
| ` M` | tests/unit/checkout-injection.test.ts | N?o |
| ` M` | tests/unit/checkout-interface.test.ts | N?o |
| ` M` | tests/unit/checkout-payment-controller.test.ts | N?o |
| ` M` | tests/unit/checkout-payment-ui.test.ts | N?o |
| ` M` | tests/unit/checkout-register-interface.test.ts | N?o |
| `??` | tests/unit/company-location-ui.test.ts | N?o |
| `??` | tests/unit/customer-agenda.test.ts | N?o |
| `??` | tests/unit/customer-details-schema.test.ts | N?o |
| `??` | tests/unit/customer-details-ui.test.ts | N?o |
| `??` | tests/unit/customer-details.test.ts | N?o |
| `??` | tests/unit/customer-modal-viewport.test.ts | N?o |
| `??` | tests/unit/customer-modal.test.ts | N?o |
| `??` | tests/unit/customer-relationship.test.ts | N?o |
| `??` | tests/unit/customer-schema.test.ts | N?o |
| `??` | tests/unit/customer-services.test.ts | N?o |
| ` M` | tests/unit/owner-professional-link-schema.test.ts | N?o |
| `??` | tests/unit/professional-agenda-visibility.test.ts | N?o |
| `??` | tests/unit/professional-management.test.ts | N?o |
| `??` | tests/unit/professionals-team.test.ts | N?o |
| ` M` | tests/unit/service-packages-schema.test.ts | N?o |
| ` M` | tests/unit/settings-cards.test.ts | N?o |
| `??` | tests/unit/sidebar-navigation-active.test.ts | N?o |
| `??` | tests/unit/tenant-timezone-ui.test.ts | N?o |
| `??` | tests/unit/tenant-timezone.test.ts | N?o |

## Migrations (10)

| Status | Arquivo | Staged |
| --- | --- | --- |
| `??` | prisma/migrations/20261103120000_agenda_calendar_publication/migration.sql | N?o |
| `??` | prisma/migrations/20261104120000_agenda_professional_calendar_inheritance/migration.sql | N?o |
| `??` | prisma/migrations/20261112120000_agenda_authorized_overlap/migration.sql | N?o |
| `??` | prisma/migrations/20261124120000_customer_admin_profile/migration.sql | N?o |
| `??` | prisma/migrations/20261125120000_customer_administrative_details/migration.sql | N?o |
| `??` | prisma/migrations/20261126120000_customer_cashback_foundation/migration.sql | N?o |
| `??` | prisma/migrations/20261127120000_cashback_usage_scope/migration.sql | N?o |
| `??` | prisma/migrations/20261128120000_cashback_checkout/migration.sql | N?o |
| `??` | prisma/migrations/20261204120000_cashback_guard_alias_disambiguation/migration.sql | N?o |
| `??` | prisma/migrations/20261204130000_cashback_sale_close_current_state/migration.sql | N?o |

## Schema preexistente (1)

| Status | Arquivo | Staged |
| --- | --- | --- |
| ` M` | prisma/schema.prisma | N?o |

## Documenta??o (29)

| Status | Arquivo | Staged |
| --- | --- | --- |
| ` M` | docs/05-api/agenda.md | N?o |
| `??` | docs/06-operacao/agenda-c1-entrega.md | N?o |
| `??` | docs/06-operacao/agenda-c2-atendimento.md | N?o |
| `??` | docs/06-operacao/agenda-c2-interface.md | N?o |
| `??` | docs/06-operacao/agenda-encaixe-autorizado.md | N?o |
| `??` | docs/06-operacao/agenda-linha-horario-atual.md | N?o |
| `??` | docs/06-operacao/agenda-rascunhos-deterministicos.md | N?o |
| `??` | docs/06-operacao/agenda-retorno-horario-geral.md | N?o |
| `??` | docs/06-operacao/beneficios-fase1.md | N?o |
| `??` | docs/06-operacao/beneficios-fase2-checkout.md | N?o |
| `??` | docs/06-operacao/beneficios-validade-abrangencia.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-corrigido-inventario.json | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-corrigido-resultado.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-inventario.json | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-resultado.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-v2-inventario.json | N?o |
| `??` | docs/06-operacao/cashback-fase2-cenario8-v2-resultado.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-entrega-final.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-fingerprint-auditoria.json | N?o |
| `??` | docs/06-operacao/cashback-fase2-fingerprint-auditoria.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-inventario-final-worktree.json | N?o |
| `??` | docs/06-operacao/cashback-fase2-inventario-final-worktree.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-inventario-worktree.md | N?o |
| `??` | docs/06-operacao/cashback-fase2-validacao-local-final.json | N?o |
| `??` | docs/06-operacao/cashback-validacao-neon-vazio.md | N?o |
| `??` | docs/06-operacao/clientes-administrativos.md | N?o |
| `??` | docs/06-operacao/clientes-dados-adicionais.md | N?o |
| `??` | docs/06-operacao/fuso-centralizado-barbearia.md | N?o |
| `??` | docs/06-operacao/fuso-operacional-confirmado.md | N?o |

## Scripts (1)

| Status | Arquivo | Staged |
| --- | --- | --- |
| `??` | scripts/cashback-fresh-neon.mjs | N?o |

## Configura??o / outros (0)

Nenhum arquivo alterado neste grupo.

## Tempor?rios removidos

Foram removidos 14 tempor?rios locais criados exclusivamente para esta valida??o; nenhum relat?rio/invent?rio definitivo foi apagado:

- .tmp-cashback-final-consolidate.mjs
- .tmp-cashback-final-lint-preexisting.json
- .tmp-cashback-final-local-build.json
- .tmp-cashback-final-local-focused.json
- .tmp-cashback-final-local-full.json
- .tmp-cashback-final-local-lint-global.json
- .tmp-cashback-final-local-lint-scope.json
- .tmp-cashback-final-local-prisma-generate.json
- .tmp-cashback-final-local-prisma-validate.json
- .tmp-cashback-final-local-results.json
- .tmp-cashback-final-local-typescript.json
- .tmp-cashback-final-local-validation.mjs
- .tmp-cashback-final-migration-hashes.json
- .tmp-cashback-final-preservation.json

Os seis tempor?rios conhecidos das execu??es/auditorias anteriores j? estavam ausentes:

- .tmp-cashback-scenario8-corrected.config.mts
- .tmp-cashback-scenario8-corrected.mjs
- .tmp-cashback-scenario8-corrected-journal.json
- .tmp-cashback-scenario8-v2-journal.json
- .tmp-cashback-scenario8-v2-execution.lock
- .tmp-cashback-fingerprint-audit.mjs

Nenhum tempor?rio correspondente permaneceu. N?o houve limpeza de fixtures no banco.

## Migrations locais ? 27/27

SHA-256 dos bytes atuais. Todos coincidem com o invent?rio PostgreSQL definitivo da execu??o anterior autorizada; nenhuma nova conex?o foi usada para esta compara??o. Os 27 tamb?m permaneceram iguais aos hashes capturados no in?cio desta consolida??o. A lista de dez arquivos de migration no worktree acima representa arquivos acumulados ainda n?o rastreados, n?o dez migrations criadas nesta etapa.

| Migration | SHA-256 |
| --- | --- |
| 0_init | `2f7eb28a5c9f560ecb21189bda3f413cc3addc5edb3edd6a0556c34ff3783b91` |
| 20260725021546_canonical_roles_and_session_version | `1395acf91560f1f0287899b90b47590a977f42481d8b13868698583487b16eb0` |
| 20260806222509_mobile_customer_catalog_foundation | `a8d008b1caa22af0c866b285b3ff4faed69e8a1e432c4c460f120f86b08aa4a3` |
| 20260813010000_service_categories | `95d7a3b1568b816d04a1737252e7c0894833fea172d9ee9882d736b12077f67f` |
| 20260813020000_link_owner_professional_profile | `126bbfe13046df1ab7f83d5c09d27a1941a264a70f2977caee3d83898e4f26f0` |
| 20260814010000_service_packages | `7792e6209e3419b96e4ae396f6329ea37157991323397dcf429b3c4eb3fe5239` |
| 20260814020000_service_package_duration | `5fb44a2483170956feca9f7162e92a0af4972db23a1a985585df5696df029313` |
| 20260924_add_tv_media | `aa9266ce43b61d7492db5ae6f4388668f5022b7a2ef443e20e5e4fa3bc76da9f` |
| 20260929_add_tv_media_duration | `f4fb18a98535dafb2398325b54572addfa85d44add1554fc79eadd675ef037e8` |
| 20261022120000_checkout_pdv_foundation | `b40706bafc64c50961fbc3145aa4cb871638e1c5dd0039ed3db7c415aad8a38f` |
| 20261022130000_checkout_duration_snapshots | `b2fa0455fcab9d52be76beed0b5d49c862045fdeecf5a041db585dcaa9f1352b` |
| 20261024160000_checkout_sale_voided_enum | `4ba7dce976ebaa6425db45360b0da7997be2c5d6e95d0f1c40b27891f362710e` |
| 20261024160100_checkout_sale_voided_guards | `bf89772de2b1108a6edacdcf984416152dbc5dc681447fec06b1953274817d61` |
| 20261024170000_checkout_pending_snapshots | `3d7d0d2c1656bf226e12ea812eee90afc5991a5d1b29b34b7a9b747a9996a008` |
| 20261029120000_agenda_foundation | `e628922588460cb5a988e72d545990ee4169814200b1378e877ea3f1c44c366e` |
| 20261029120100_agenda_checkout_links | `e5cbb42f39e025b23e92e1fc2d4b109a5cf205835cb6ba6a2529b3d13d30d24c` |
| 20261030120000_agenda_barber_self_booking | `6fbfda14a087189d7eae5145a1c6a80f0090cbad3a017764de225ae9a64a4937` |
| 20261103120000_agenda_calendar_publication | `622a180afabcfd007093d9dd4e74f08e848f58155705e92f91a47e64e89bb782` |
| 20261104120000_agenda_professional_calendar_inheritance | `da0fc5d6c457c4d97aa086945f2208363728512eae361073e877513cf9dcc312` |
| 20261112120000_agenda_authorized_overlap | `a19306dfdc1b8d5d45eec79fbedab97e6eb640189914d018910808a754b1da37` |
| 20261124120000_customer_admin_profile | `78d3852842fa2aa80cbf23ee63970e8be16b2ac6de3cf3bd3d4360ab1633882b` |
| 20261125120000_customer_administrative_details | `e1bce315ceb5d8347a3e4d9d05fbae1d6583c23b44a874454de9916edc16bf7f` |
| 20261126120000_customer_cashback_foundation | `0680a41ca2c183aa44f98c4553877a5034fd1f020c125f7c18a22cdd1a94e06d` |
| 20261127120000_cashback_usage_scope | `febdae0e738528105d6ea9ce5a5655755339c49e76bfcf67b3c63eb78d84f5a9` |
| 20261128120000_cashback_checkout | `651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac` |
| 20261204120000_cashback_guard_alias_disambiguation | `b75c4dc4534821690630ea1001a2d2c3e6304dfcf84e3765e168545d9f2b2583` |
| 20261204130000_cashback_sale_close_current_state | `bebc747184aa2e0bc1ba235a9175bce5b22c670b5fc5a51a2d941f2e54c6336a` |

## Prontid?o e pend?ncias

Pronta para revis?o da Fase 2, com testes locais e build aprovados. O lint global ainda registra 13 erros preexistentes em nove arquivos iguais ao HEAD e 15 avisos; n?o est? globalmente verde. Um commit exige revis?o/sele??o cuidadosa das altera??es acumuladas e depend?ncias. O banco/branch Neon ? descart?vel e n?o deve ser usado como produ??o.

[Entrega final](cashback-fase2-entrega-final.md) ? [Resultados locais](cashback-fase2-validacao-local-final.json) ? [Invent?rio em JSON](cashback-fase2-inventario-final-worktree.json).
