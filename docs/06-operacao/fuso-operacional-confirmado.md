# Fuso operacional confirmado pelo proprietário — 05/11/2026

Esta entrega substitui a regra anterior que persistia diretamente o resultado geográfico. A localização continua geográfica; `Barbershop.timezone` passa a representar exclusivamente o horário operacional escolhido pelo proprietário. Nenhuma migration, coluna, enum ou dependência foi criada.

## Configuração de Nova Xavantina

O fluxo permite manter Nova Xavantina/MT e escolher **Horário de Brasília — UTC−3**, com payload `operationalTimezone: America/Sao_Paulo`. A consulta geográfica pode continuar sugerindo `America/Cuiaba`.

A interface apresenta separadamente:

- Localização: Nova Xavantina — MT;
- Fuso sugerido pela localização: Cuiabá — UTC−4;
- Horário utilizado pela barbearia: Brasília — UTC−3.

Os offsets dos rótulos são formatados a partir do IANA; não são campos editáveis nem valores aplicados aos instantes. A seleção contém somente os 16 fusos IANA brasileiros suportados, com rótulos amigáveis. Não há exceção de código por nome de cidade ou tenant, nem alteração automática de todos os tenants para Brasília.

**O cadastro real não foi alterado nesta execução.** Nenhum banco foi acessado. Para efetivar, o proprietário deve abrir `/dashboard?view=perfil`, informar Nova Xavantina/MT, escolher Brasília, consultar e confirmar. Se existirem impedimentos, a operação é recusada sem efeitos parciais.

## Contrato e persistência

- Preview e gravação de `/api/company/location` exigem `operationalTimezone` da lista validada pelo servidor, além dos dados de localização existentes. O preview permanece somente leitura.
- A gravação continua exigindo `expectedImpact`, `acknowledge: true` e `Idempotency-Key`, com tenant, identidade e papel exclusivamente da sessão.
- O resultado geográfico fica em `location.timezone`, apenas como sugestão. Não é copiado para o campo operacional.
- A primeira configuração exige confirmação explícita, mesmo se o IANA escolhido coincidir com o valor atual. Não se presume escolha manual a partir de um cadastro legado.
- O GET retorna o IANA operacional existente e `operationalTimezoneConfirmed`. A evidência vem da auditoria imutável do tenant: `timezoneSelection: OWNER`, `operationalTimezone`, `suggestedTimezone`, antes/depois, autor e data.
- O perfil é lido em uma transação RepeatableRead para não combinar escolha e evidência de momentos distintos. Um TransactionClient injetado continua sendo respeitado.
- Recarregar ou consultar outra localização preserva a escolha confirmada. Uma alteração de endereço por outro fluxo não apaga a confirmação do fuso; apenas invalida a evidência geográfica antiga daquele endereço. Se o valor operacional for alterado fora do evento confirmado, não se afirma confirmação inexistente.
- Novos clientes não podem forjar `operationalTimezoneConfirmed`, `suggestedTimezone`, papel ou identidade. Clientes antigos sem a escolha explícita recebem erro de validação, em vez de substituir a escolha por geografia.
- A consulta externa continua recebendo somente cidade/estado/país; não recebe endereço completo, fuso operacional ou dados de clientes.

## Preflight, bloqueio e concorrência

A gravação continua dentro de uma única transação Serializable, com retry limitado já existente. Antes de criar ator, auditoria, idempotência ou alterar o tenant:

1. Revalida proprietário, vínculo atual e tenant ativo.
2. Bloqueia o tenant, o escopo SHOP e os escopos profissionais em ordem estável.
3. Bloqueia as linhas dos profissionais com `FOR NO KEY UPDATE`, compatível com o domínio de locks das reservas/bloqueios.
4. Reconsulta a localização, o relógio transacional, o valor operacional, as publicações e os compromissos.
5. Para mudança de IANA, identifica categorias impeditivas: atendimentos futuros, atendimentos em andamento (mesmo se a reserva prevista já terminou), bloqueios ativos/futuros, publicações futuras, vigências abertas já delimitadas, publicações de profissionais inativos ou incompatíveis com o fuso atual.
6. Retorna 409 com categorias e quantidades, sem nomes, IDs de clientes ou outros detalhes privados. Um impedimento que surgiu depois do preview também é informado por categoria antes de qualquer escrita.
7. Sem impedimentos, exige que o fingerprint corresponda ao impacto conferido. Só então grava o fuso e republica calendários pelos mecanismos existentes de revisão, supersessão e auditoria.

Nenhum atendimento ou bloqueio é reprogramado automaticamente. Registros encerrados, snapshots, instantes UTC, filhos históricos e rascunhos antigos permanecem preservados. Uma confirmação do mesmo fuso não desloca compromissos nem republica calendários. Replays preservam a resposta original sem novas escritas ou nova consulta geográfica; payload divergente continua em conflito.

## Consumidores

Agenda, linha atual, preview, criação/edição de atendimento, bloqueios, calendários e Checkout continuam lendo o campo operacional do tenant autenticado. Não consultam geografia para determinar o horário de funcionamento. O cabeçalho apresenta “Horários conforme o funcionamento da barbearia — Brasília” quando esse for o valor confirmado. O relógio continua usando Date.now e conversão IANA única, sem offset do navegador.

## Validação e limites

Os testes incluem sugestão MT/Cuiabá com escolha Brasília, persistência após recarregar e nova consulta, primeira confirmação, endereço alterado sem perda da escolha, isolamento entre tenants, rejeição de offsets/IANA não suportado, categorias 409 sem nenhuma escrita, compromisso surgindo depois do preview, republicação e rollback já existentes, preview/criação/bloqueio em Brasília, linha independente do navegador e bootstrap do Checkout usando Brasília com cidade Nova Xavantina preservada.

Foram adicionados 21 testes, preservando os testes anteriores. Suíte completa isolada: **1.868 aprovados, 47 ignorados**. Houve uma tentativa anterior com timeout de inicialização de um worker do Vitest; a repetição isolada concluiu sem erros. Os 47 testes específicos das telas ajustadas também passaram. TypeScript, build `next build --webpack`, lint dos arquivos envolvidos e `git diff --check` passaram.

A validação PostgreSQL real, a chamada geográfica real e a revisão visual autenticada não foram executadas; as consultas dos testes usam clientes injetados e mocks. Schema, migrations, `.env` e dependências permanecem intactos. Sem commit ou push.

## Arquivos desta entrega

- `src/lib/operational-timezones.ts`
- `src/lib/tenant-location.ts`
- `src/lib/agenda/company-location.ts`
- `src/features/company/location-selection.ts`
- `src/features/company/location-fields.tsx`
- `src/features/company/company-profile.tsx`
- `src/features/agenda/components/toolbar.tsx`
- `src/features/agenda/components/agenda-screen.tsx`
- `src/features/agenda/components/details.tsx`
- `src/features/agenda/calendars/operating-hours-screen.tsx`
- `src/features/agenda/calendars/operating-dialogs.tsx`
- `src/features/agenda/calendars/inheritance-dialog.tsx`
- `src/features/checkout/components/checkout-screen.tsx`
- `tests/unit/tenant-timezone.test.ts`
- `tests/unit/company-location-ui.test.ts`
- `tests/unit/agenda-operating-hours.test.ts`
- `tests/unit/tenant-timezone-ui.test.ts`
- `tests/routes/company-location.test.ts`
- `tests/routes/checkout-bootstrap.test.ts`
- `docs/06-operacao/fuso-centralizado-barbearia.md`
- Este relatório.
