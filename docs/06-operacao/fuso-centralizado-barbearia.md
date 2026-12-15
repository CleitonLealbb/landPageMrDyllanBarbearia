# Fuso centralizado da barbearia

> Atualização de 05/11/2026: a detecção geográfica passou a ser somente sugestão. O contrato atual de escolha e confirmação operacional, bloqueios e persistência está em [Fuso operacional confirmado](fuso-operacional-confirmado.md). As descrições anteriores de gravação automática do resultado geográfico foram substituídas por esse contrato.

O campo existente `Barbershop.timezone` continua sendo a fonte definitiva. Nenhuma coluna, tabela, enum ou migration foi criada ou alterada. Os 26 arquivos conferidos de Prisma, dependências e identidade visual mantiveram seus hashes.

## Perfil da Empresa e resolução

O Perfil da Empresa permite ao proprietário informar endereço, cidade, estado/região e país. O servidor identifica a localização e seu fuso IANA por consulta ao [Open-Meteo Geocoding](https://open-meteo.com/en/docs/geocoding-api), com dados do GeoNames. A consulta transmite somente cidade, estado/região e país. Não envia endereço completo, tenant, sessão ou dados pessoais. Há timeout de cinco segundos; resultados ausentes, ambíguos ou incompatíveis não recebem um fuso padrão.

A interface comum usa estados brasileiros com nome completo, envia UF e mostra Brasil (BR somente no payload). O contrato do servidor permanece o mesmo; na consulta geográfica, a UF é expandida para o nome do estado. O fornecedor deve permanecer adequado ao uso comercial contratado do SaaS; sua substituição é possível por `LocationResolver` injetável, sem modificar as regras de domínio.

O endereço permanece no campo existente. Cidade/região/país e a evidência da identificação ficam no evento imutável `agenda.location.update`, no ledger de auditoria existente. A leitura só usa essa localização se o endereço e o fuso atuais ainda corresponderem à evidência; cadastros legados sem evidência mostram “cidade ainda não confirmada”. Não se tenta extrair uma cidade de endereço livre nem usar preferências do navegador.

## Contratos

- `GET /api/company/location`: perfil mínimo e localização verificada, somente proprietário.
- `POST /api/company/location/preview`: endereço/cidade/região/país; identificação, fuso anterior e proposto, quantidade de atendimentos futuros, até cinco exemplos de horários preservados, calendários que receberão nova publicação e fingerprint do impacto. Sem escritas.
- `PUT /api/company/location`: mesma seleção, `expectedImpact`, `acknowledge: true` e `Idempotency-Key`. Tenant, identidade e papel vêm exclusivamente da sessão. Fuso enviado pelo cliente é rejeitado.
- `POST /api/agenda/local-time`: somente data/hora civil. Usa o fuso autenticado do tenant e retorna zero, uma ou duas ocorrências reais. Não cria ator, auditoria, reserva nem idempotência.
- Bootstrap da Agenda/calendários inclui `city` verificada ou null. Checkout inclui `timezone` e `city`. Nenhuma regra financeira foi modificada.

## Mudança de fuso e histórico

A gravação usa a fábrica injetável e uma única transação Serializable com retry já existente. Revalida vínculo, bloqueia o tenant e os escopos dos calendários, identifica novamente a cidade e compara o impacto confirmado antes de qualquer escrita. Replays devolvem a resposta original sem nova consulta geográfica.

Mudança de endereço no mesmo fuso não modifica calendários ou atendimentos. Em mudança de fuso, publicações vigentes abertas ganham sucessoras completas no novo fuso, com cópia explícita de janelas e exceções, incremento de revisão e auditoria de criação, supersessão e publicação. Os instantes de transição usam o relógio transacional do PostgreSQL. Somente vigência e autor da supersessão mudam na publicação anterior, pelas exceções já autorizadas nos guards. Snapshots e filhos históricos não são alterados ou apagados. Os rascunhos anteriores permanecem históricos.

Uma publicação futura ou uma vigência já delimitada impede a mudança com HTTP 409, sem gravação parcial. Personalização vinculada a profissional inativo também precisa ser revisada antes de permitir sua nova publicação. Não há cancelamento automático nem deslocamento de atendimentos.

Instantes UTC e snapshots dos atendimentos permanecem intactos. A confirmação mostra como esses instantes aparecerão na nova grade. Os detalhes usam o fuso histórico do atendimento. A edição de atendimento no fuso anterior continua recusada pelo contrato existente; deve ser revisado individualmente e recriado quando necessário, sem alterar seu snapshot.

No dia da transição, a grade pode conter duas publicações com fusos distintos: o trecho histórico encerrado permanece indisponível para novas reservas na grade do novo fuso; a publicação nova define os horários disponíveis após a transição. Histórico e detalhes continuam acessíveis no fuso registrado. Uma publicação ainda aberta com fuso incompatível continua retornando conflito, sem reinterpretar suas janelas.

Após sucesso, o evento existente de atualização de horários invalida Agenda, configuração e Checkout, inclusive entre abas. Resposta incerta preserva a mesma chave e conteúdo; 409 exige nova conferência.

## Interface e DST

A indicação comum é “Horários conforme o fuso da barbearia — {cidade}”. Foram retirados os campos numéricos de UTC e as seções técnicas de horário de verão. Somente duas ocorrências reais devolvidas pelo servidor exibem um seletor “Primeira ocorrência / Segunda ocorrência”. Uma hora inexistente pede outra hora. Preview e gravação definitiva continuam revalidando o fuso e a disponibilidade.

## Validação local

- 43 testes novos: geografia, isolamento/autorização, mudança de localização, snapshots, calendário no dia da transição, falha intermediária, replay e conflito, DST e interface.
- Suíte completa após o refinamento: 1.829 aprovados, 47 ignorados; os testes PostgreSQL opt-in não foram habilitados.
- TypeScript e lint dos arquivos envolvidos passaram.
- Build `next build --webpack` e `git diff --check` passaram.
- Nenhum banco foi acessado, nenhuma migration aplicada, nenhum commit/push feito. O provedor e a transação PostgreSQL real não foram executados nesta validação; as chamadas de testes são injetadas/mocadas.
- Revisão visual autenticada ainda deve ser feita no ambiente local autorizado: `/dashboard?view=perfil`, `/dashboard?view=agenda`, `/dashboard/configuracoes/horarios-agenda` e `/dashboard?view=checkout`.

## Git e escopo

Branch `feat/agenda-operacional`, HEAD `f7e3fb9`, nada staged. Esta entrega envolve 44 arquivos: 32 já existentes e 12 novos (incluindo este relatório). O worktree acumulado contém 119 arquivos, sendo 83 não rastreados e 36 rastreados modificados. O trabalho anterior foi preservado.

## Arquivos desta entrega

- `src/components/views/perfil-empresa-views.tsx`
- `src/features/agenda/calendars/operating-hours-screen.tsx`
- `src/features/agenda/calendars/operating-summary.tsx`
- `src/features/agenda/components/agenda-screen.tsx`
- `src/features/agenda/components/appointment-form.tsx`
- `src/features/agenda/components/block-form.tsx`
- `src/features/agenda/components/details.tsx`
- `src/features/agenda/components/toolbar.tsx`
- `src/features/agenda/http.ts`
- `src/features/checkout/components/cash-panel.tsx`
- `src/features/checkout/components/checkout-screen.tsx`
- `src/features/checkout/components/receipt.tsx`
- `src/features/checkout/types.ts`
- `src/lib/agenda/calendars.ts`
- `src/lib/agenda/dates.ts`
- `src/lib/agenda/factory.ts`
- `src/lib/agenda/foundation.ts`
- `src/lib/agenda/production.ts`
- `src/lib/agenda/queries.ts`
- `src/lib/checkout/bootstrap.ts`
- `tests/setup/agenda-interface.ts`
- `tests/setup/operating-hours.ts`
- `tests/setup/checkout.ts`
- `tests/unit/agenda-operating-hours.test.ts`
- `tests/unit/checkout-edit-interface.test.ts`
- `tests/unit/checkout-history-interface.test.ts`
- `tests/unit/checkout-history-operations.test.ts`
- `tests/unit/checkout-interface.test.ts`
- `tests/unit/checkout-payment-controller.test.ts`
- `tests/unit/checkout-payment-ui.test.ts`
- `tests/unit/checkout-register-interface.test.ts`
- `src/app/api/agenda/local-time/route.ts`
- `src/app/api/company/location/preview/route.ts`
- `src/app/api/company/location/route.ts`
- `src/features/agenda/components/civil-time-choice.tsx`
- `src/features/company/company-profile.tsx`
- `src/lib/agenda/company-location.ts`
- `src/lib/agenda/local-time.ts`
- `src/lib/tenant-location.ts`
- `tests/routes/company-location.test.ts`
- `tests/unit/tenant-timezone-ui.test.ts`
- `tests/unit/tenant-timezone.test.ts`
- `src/lib/agenda/availability.ts`
- `docs/06-operacao/fuso-centralizado-barbearia.md`

## Refinamento da localização brasileira (05/11/2026)

Seleção dos 27 estados com envio de UF, país Brasil com envio de BR, ação Confirmar localização e resumo da cidade/UF reconhecidas com nome amigável do fuso. A identificação do fornecedor deixou a interface operacional e permanece documentada aqui. O endereço completo continua restrito ao cadastro e à auditoria, sem envio ao geocodificador.

Se o preview oficial indicar o mesmo fuso, o formulário grava imediatamente com o fingerprint validado e a chave idempotente, sem diálogo de impacto. Somente mudanças efetivas indicadas pelo servidor abrem a confirmação. Conflitos, bloqueios de publicação futura e indisponibilidade mantêm suas mensagens específicas; respostas incertas preservam a mesma intenção para repetir.

Oito testes adicionais cobrem os estados/UF, payload BR, resumo reconhecido, gravação sem confirmação adicional no mesmo fuso e confirmação antes de mudança. Schema, migrations, endpoints e contrato de timezone foram preservados.
