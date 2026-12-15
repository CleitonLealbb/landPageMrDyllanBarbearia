# Entrega final — Cashback Fase 2

Consolidada em 09/12/2026, exclusivamente por validação local. **Nenhum banco foi acessado nesta consolidação.** Os cenários PostgreSQL não foram repetidos.

## Resultado funcional documentado

Os cenários PostgreSQL **1–8 estão PASS**, conforme os relatórios definitivos anteriores. Os cenários 1–7 usaram rollback. O cenário 8 corrigido foi executado **uma única vez após a correção**, em tenant novo, com commits e retenção autorizados. A primeira execução histórica FAIL e os preflights bloqueados continuam arquivados.

Tenant novo: `CASHBACK_CHECKOUT_RACE_9e310f8f-f4c8-42b1-b9f3-dad63176f619:tenant`.

- Três fluxos concorrentes aprovados: chaves distintas; mesma chave/mesma intenção com duas respostas equivalentes; mesma chave/intenção divergente com 409 específico e replay vencedor preservado.
- 64 fixtures antigas preservadas integralmente entre início e fim pelo v2 prospectivo aceito. A aceitação não certifica retroativamente os campos não arquivados; v1 histórico permanece preservado.
- 81 novas fixtures retidas: variante do vencedor com cashback integral, dentro da previsão 81/84.
- Total documentado: **1 bootstrap + 64 antigas + 81 novas + 0 inesperados = 146 registros da aplicação**, dos quais 145 são fixtures dos cenários.
- Exatamente um OPENING zero no tenant novo, sem saleId/paymentId; nenhum Payment financeiro. Três settlements, três lotes consumidos, seis entradas de ledger, três comissões e 14 atores/auditorias/idempotências de cada espécie.
- Bootstrap v1/v2, histórico e 27/27 checksums preservados na comparação antes/depois. O estado não foi consultado novamente nesta entrega.

Resultado, IDs sanitizados por tabela, hashes e traces: [cenário 8 corrigido](cashback-fase2-cenario8-v2-resultado.md) e [inventário definitivo](cashback-fase2-cenario8-v2-inventario.json).

**O banco e a branch Neon são descartáveis e não devem ser usados como produção.** As fixtures protegidas serão descartadas com esse ambiente; não executar DELETE, TRUNCATE, seed, resolve ou reparos para limpeza.

## Validação local final

Todos os comandos receberam ambiente filho com DATABASE_URL fictícia local e opt-ins PostgreSQL removidos. A suíte completa excluiu expressamente tests/integration/**; testes locais usam mocks e bloqueio de rede. Prisma validate/generate não exigem conexão. O build oficial também recebeu o destino fictício, sem alterar .env.

| Verificação | Resultado numérico / detalhe | Estado |
| --- | --- | --- |
| Testes focados | 1160/1160; 49 arquivos | PASS |
| Suíte local completa | 2525/2525; 141 arquivos; zero ignorados; tests/integration/** excluído | PASS |
| Prisma validate | Schema válido; sem conexão | PASS |
| Prisma generate | Prisma Client 6.6.0 | PASS |
| TypeScript | tsc --noEmit | PASS |
| Lint do escopo | 105 arquivos; zero erros/avisos | PASS |
| Lint global | 535 arquivos; 13 erros e 15 avisos | FAIL preexistente |
| Build oficial | npm.cmd run build; 53 páginas estáticas geradas | PASS |
| git diff --check | Sem erros; repetido após documentação/limpeza | PASS |

O build oficial executou novamente prisma generate e a checagem TypeScript do Next.js 16.2.4. Avisos não bloqueantes: output explícito do Prisma para futura versão 7, convenção middleware/proxy e base Browserslist desatualizada. Dependências não foram atualizadas.

## Lint global preexistente

Os 13 erros estão em nove arquivos **iguais ao HEAD**. Nenhum foi editado nesta consolidação. Os 15 avisos também estão fora do escopo de cashback, cujo lint foi zero/zero. Não foram feitas correções alheias ou alterações de regras.

| Arquivo | Erros | Regras | Igual ao HEAD |
| --- | ---: | --- | --- |
| custom.d.ts | 3 | @typescript-eslint/no-explicit-any | Sim |
| next.config.ts | 1 | @typescript-eslint/no-explicit-any | Sim |
| src/components/layout/nav-user.tsx | 1 | react-hooks/set-state-in-effect | Sim |
| src/components/ui/sidebar.tsx | 1 | react-hooks/purity | Sim |
| src/components/views/marketing-views.tsx | 1 | react-hooks/set-state-in-effect | Sim |
| src/features/barbershops/components/DeleteBarbershopDialog.tsx | 2 | react/no-unescaped-entities | Sim |
| src/features/services/components/services-view.tsx | 2 | react-hooks/set-state-in-effect | Sim |
| src/hooks/use-mobile.tsx | 1 | react-hooks/set-state-in-effect | Sim |
| tailwind.config.js | 1 | @typescript-eslint/no-require-imports | Sim |

Diagnósticos completos e lista dos 105 arquivos de lint do escopo: [validação local em JSON](cashback-fase2-validacao-local-final.json).

## Auditoria estática final

| Item | Conclusão |
| --- | --- |
| Erros elegíveis | Somente SQLSTATE 40P01/40001; Prisma P2034 é classificado como 40001. Erros arbitrários com texto/código forjado não habilitam retry. |
| Limite | Três tentativas financeiras totais; esperas de 50/100 ms entre tentativas. Na execução PostgreSQL corrigida, máximo observado de duas. |
| Atomicidade | Cada tentativa executa mutate inteiro dentro de uma nova transação Serializable; não repete apenas Payment, cashback ou ledger. |
| Intenção | Chave, principal e payload capturados uma vez e mantidos entre tentativas. |
| Replay | Até três consultas novas de recuperação por aborto transitório, com esperas de 50/100 ms; replay só de registro confirmado. São leituras separadas das três tentativas financeiras. |
| Exclusões | Domínio, integridade e validação não repetem trabalho financeiro. Conflito de unicidade pode apenas consultar idempotência confirmada, sem retry financeiro. Falha de replay não mascara a exceção transitória original; 409 de intenção divergente permanece específico. |
| Commit desconhecido | Perda de confirmação/erro de conexão não habilita repetição financeira automática. Sucesso HTTP com cliente raiz somente após commit reconhecido ou replay persistido confirmado. |
| TransactionClient externo | Sem transação aninhada, sem retry/replay externo automático; chamador coordena rollback, commit e eventual reinício. O resultado interno não é confirmação de commit. |
| Locks | Autorização → consulta de idempotência → lock do tenant → ator → caixa → venda → demais recursos. Prelock opt-in só na finalização. |
| Barreira | Uma chegada inicial por concorrente; retries e leituras de replay não reentram. Dois PrismaClient independentes e Serializable foram observados. |
| Duplicação | Cenário 8 comprovou uma operação por intenção confirmada, sem duplicar pagamentos, settlements, lotes, ledger, comissão, auditoria ou idempotência. |

Fontes revisadas: src/lib/agenda/retry.ts, src/lib/agenda/errors.ts, src/lib/checkout/client.ts, src/lib/checkout/transaction.ts, src/lib/checkout/finalization.ts, tests/integration/cashback-concurrency-observer.ts e tests/unit/checkout-finalization-recovery.test.ts. A recuperação integral de transações abortadas preserva atomicidade; os testes de rollback verificam uma única persistência final, em vez de repetir etapas isoladas.

## Migrations e integridade

As 27 migrations locais permanecem byte a byte iguais ao início desta consolidação e seus hashes coincidem com o inventário definitivo PostgreSQL. Os testes também conferiram o manifesto das 24 anteriores à Fase 2. Nenhuma migration nova foi criada ou aplicada nesta entrega local.

Migrations da Fase 2 e reparos incrementais já existentes/aplicados na validação descartável:

- 20261128120000_cashback_checkout — fundação financeira da Fase 2; parênteses mínimos do CASE corrigidos antes da aplicação concluída.
- 20261204120000_cashback_guard_alias_disambiguation — alias entry_lot remove a ambiguidade PL/pgSQL, sem mudar regras.
- 20261204130000_cashback_sale_close_current_state — trigger diferido relê Sale por tenant + ID e valida o estado final, preservando trigger/MVCC.

Schema, produção, testes, scripts, dependências e .env/.env.local permaneceram intactos nesta consolidação. O schema já possui alterações acumuladas em relação ao HEAD; preservação nesta etapa não significa worktree limpo. Prisma Client e artefatos de build foram regenerados normalmente.

Os hashes completos das 27 migrations, os status Git e todos os arquivos acumulados estão no [inventário final do worktree](cashback-fase2-inventario-final-worktree.md) e seu [JSON](cashback-fase2-inventario-final-worktree.json). Relatórios e inventários anteriores permanecem preservados.

## Temporários e prontidão

Os temporários conhecidos da execução financeira já estavam ausentes. Serão removidos somente os arquivos locais de validação listados no inventário final, preservando relatórios definitivos e todo o trabalho acumulado. Não houve limpeza de fixtures.

Pronta para **revisão da Fase 2**. A validação funcional/local do escopo está aprovada; o lint global ainda falha por dívida técnica preexistente. O worktree inclui Agenda, Clientes e outros fluxos acumulados, portanto qualquer commit precisa revisar e selecionar o escopo e suas dependências, sem atribuir todos os arquivos ao cashback. Nenhum commit ou push foi feito.

Pendências reais: lint global preexistente; revisão seletiva do worktree; avaliação separada de produção/contabilidade e das origens de checksums do banco legado já documentadas. A aprovação dos oito cenários não cobre todas as intercalações possíveis. Gift cards, fidelidade e assinaturas permanecem fora da Fase 2.
