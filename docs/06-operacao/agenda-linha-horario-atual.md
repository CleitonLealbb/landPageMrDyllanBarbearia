# Linha de horário atual da Agenda — 05/11/2026

## Investigação

O código anterior posicionava a linha por `(now.getTime() - primeiroSlotUTC) / 900000 * 48`, verificando a data com `civil(now, bootstrap.timezone)`. Não foram encontrados `getHours`, `getTimezoneOffset`, `Date.UTC`, ajustes fixos de 240 minutos ou reaplicação de offset nesse caminho. Essa fórmula já coincide com a hora local nos casos normais; a inspeção não demonstrou que um offset duplicado fosse a causa do atraso observado.

O bootstrap informado foi `America/Cuiaba`. Os horários real e indicado foram enviados como `HH:MM`, sem valores concretos. Por isso não foi possível medir ou reproduzir o desvio visual original. Nenhum banco ou endpoint autenticado foi consultado nesta investigação.

## Implementação

`currentTimePosition(instant, timezone, viewedDate, gridStart, gridEnd)` é pura. O instante é um epoch em milissegundos e os limites da grade são minutos civis desde meia-noite. Faz uma única conversão IANA via `civil`, retorna `visible`, `elapsedMinutes`, `today` e `time`, e usa o intervalo `[gridStart, gridEnd)`. Fora da data local atual ou da grade, não exibe a linha. Minutos decorridos podem ser negativos antes da grade, sem produzir uma linha visível.

O relógio da tela nasce de `Date.now()` e é atualizado com outro `Date.now()` a cada 30 segundos, além de foco/visibilidade. Dia, Semana, Lista e a navegação inicial usam a mesma função `barbershopClock`, com o timezone do bootstrap autenticado. O botão Hoje consulta `Date.now()` no momento da ação.

A grade recebe o instante compartilhado, encontra o slot real correspondente e usa os minutos locais para posicionar a linha dentro dele. Isso preserva as duas ocorrências de uma hora repetida e a ausência de slots fictícios em gaps DST, sem aplicar offsets novamente. Uma alteração de data ou timezone recalcula a posição na renderização seguinte; a meia-noite deixa de marcar a data anterior. O layout existente de 48 pixels por 15 minutos foi preservado.

Os offsets que continuam no código de criação/edição de atendimentos e na enumeração dos slots pertencem aos contratos existentes de escolha de ocorrências DST. Não participam do relógio atual. Nenhum campo manual de UTC foi reintroduzido.

## Testes e validação

- 18 testes determinísticos novos com relógio congelado: Cuiabá, navegador em outro fuso, servidor UTC, conversão única, datas vizinhas, meia-noite, limites da grade, atualização após um minuto e cleanup, posição em pixels, troca de timezone, definição compartilhada de Hoje, inicialização próxima à meia-noite e duas ocorrências reais DST.
- Exemplo validado: `2026-11-05T14:15:00Z` → `10:15` em Cuiabá, 135 minutos após o início de uma grade às 08:00; posição 432 px.
- Suíte completa: 1.847 aprovados e 47 ignorados. Os testes PostgreSQL opt-in permanecem desativados.
- TypeScript, lint dos arquivos envolvidos e `git diff --check` passaram. Build `next build --webpack` também passou.
- A posição visual no ambiente autenticado ainda precisa ser conferida com horários concretos. Os testes confirmam o novo cálculo; não demonstram a causa do atraso originalmente relatado.

## Arquivos

- `src/features/agenda/current-time.ts`
- `src/features/agenda/helpers.ts`
- `src/features/agenda/controller.ts`
- `src/features/agenda/components/agenda-grid.tsx`
- `src/features/agenda/components/agenda-screen.tsx`
- `src/features/agenda/components/agenda-list.tsx`
- `src/features/agenda/components/toolbar.tsx`
- `tests/unit/agenda-current-time.test.ts`
- Este relatório.

Schema, migrations, dependências, timezone centralizado, permissões, APIs e regras transacionais foram preservados. Sem banco, migration aplicada, commit ou push.
