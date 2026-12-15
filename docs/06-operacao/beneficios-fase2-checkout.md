# Cashback — Fase 2 / Checkout

## Ativação e compatibilidade

Estado atual em 09/12/2026: cenário 8 corrigido **PASS em uma única execução autorizada**, com os três fluxos concorrentes aprovados. Foram retidas 81 novas fixtures; as 64 antigas permaneceram integralmente iguais entre início e fim pela baseline prospectiva v2 aceita. Estado final: 1 bootstrap + 145 fixtures = 146 registros da aplicação; 27 migrations ativas/concluídas e 27/27 checksums corretos. Ver [resultado atual e inventário](cashback-fase2-cenario8-v2-resultado.md). Nenhuma migration foi aplicada nesta execução.

Consolidação final local de 09/12/2026: **1.160 testes focados e 2.525 testes da suíte local completa aprovados**, sem executar PostgreSQL. Prisma validate/generate, TypeScript, lint do escopo (105 arquivos, zero erros/avisos), build oficial e diff check aprovados. O lint global permanece com 13 erros preexistentes em nove arquivos iguais ao HEAD e 15 avisos, sem correções alheias. Ver [entrega final e auditoria do retry](cashback-fase2-entrega-final.md), [validação local](cashback-fase2-validacao-local-final.json) e [inventário final do worktree](cashback-fase2-inventario-final-worktree.md).

**O banco e a branch Neon de validação são descartáveis e não devem ser usados como produção.** As 145 fixtures dos cenários permanecem protegidas para descarte com o ambiente, além do bootstrap. Nenhuma conexão ou limpeza foi feita nesta consolidação.

Registro histórico de 08/12/2026: migrations da Fase 2 e suas duas correções incrementais já aplicadas no banco descartável `cashback_fase2_validation`. A primeira execução ampliada terminou em FAIL no replay concorrente e reteve 64 registros exclusivos, preservados na execução atual. Veja o [resultado histórico do cenário 8](cashback-fase2-cenario8-resultado.md).

Inventário: 2 tabelas (`CashbackSale`, `CashbackRecoveryEntry`), 1 enum (`CashbackRecoveryKind`), 2 valores adicionais em `CashbackEntryKind` (`REDEMPTION`, `REVOKE`), 4 colunas nos modelos existentes, 12 FKs compostas, 12 índices, 3 CHECKs, 6 funções novas, 2 funções substituídas e 6 triggers novas. Um índice antigo de unicidade do ledger é substituído por unicidade por venda e unicidade parcial de concessão/vencimento por lote. Nenhuma linha histórica é reescrita ou apagada.

Funções novas: `cashback_require_serializable`, `cashback_checkout_amounts`, `cashback_require_checkout`, `cashback_validate_checkout`, `cashback_sale_activation_guard`, `cashback_check_sale_close`. Substituições: `cashback_guard`, `cashback_consistency`. A projeção existente continua sendo atualizada exclusivamente pelo trigger de lançamentos.

`Sale.cashbackEnabled` nasce false na migration, inclusive nas vendas anteriores. Somente novas comandas criadas pelos serviços do Checkout ou da Agenda recebem true. Não é editável por payload nem por UPDATE posterior. Vendas antigas não recebem geração retroativa. Replays antigos continuam devolvendo a resposta já armazenada.

Uma publicação com `usageScope = null` mantém sua semântica histórica da Fase 1 e não ativa geração automática no Checkout. A Fase 2 exige uma publicação de utilização independente. Lotes antigos continuam utilizáveis conforme a política corrente, preservando seus snapshots e validade originais. Não há publicação ou alteração automática dos valores escolhidos pelo proprietário, incluindo 365 dias e 100%.

## Fórmulas e arredondamento

Todos os valores são centavos inteiros; percentuais são pontos-base. Cálculos multiplicativos e somas de base usam BigInt. A simulação administrativa continua informativa e separada do fechamento.

1. O desconto comercial já está rateado em `SaleItem.totalCents` pelos mecanismos existentes. Itens removidos não participam.
2. Base de uso: soma dos totais líquidos dos itens permitidos para utilização. Gorjetas não integram essa base.
3. Máximo de uso: mínimo entre saldo disponível não vencido, piso de `baseDeUso × maximumUseBasisPoints / 10000` e total restante da venda.
4. Rateio do valor utilizado: maiores restos, ponderados pelos totais líquidos permitidos. Desempate pela ordem lexicográfica do ID imutável do item. A soma dos rateios é exatamente o valor utilizado.
5. Compra mínima de geração: total líquido dos itens que geram cashback, após desconto comercial e antes da quitação promocional.
6. Base financeira de geração: para cada item elegível, seu total líquido menos o cashback rateado a ele. Itens não elegíveis, gorjetas e troco não geram cashback.
7. Geração: arredondamento half-up em centavos, `(baseFinanceira × basisPoints + 5000) / 10000`. Compra integralmente quitada com cashback gera zero.
8. Recuperação pendente abate somente cashback automático futuro. Crédito disponível nunca fica negativo e nenhum dinheiro é cobrado por esse motivo. A concessão interna da Fase 1 permanece uma operação explícita do proprietário.

Exemplo: R$ 100 líquidos elegíveis, uso de R$ 40, pagamento financeiro de R$ 60, taxa de 3% → R$ 1,80 gerado antes de eventual compensação de recuperação pendente.

Cashback não é desconto comercial nem recebimento em dinheiro/cartão: `Sale.totalCents` e as bases de comissão são preservados. `Payment` registra apenas os meios financeiros existentes. A soma dos pagamentos aplicados com `CashbackSale.usedCents` quita a venda, sem duplicar receita. O caixa recebe apenas o dinheiro aplicado; troco mantém a regra anterior. Relatórios por meio financeiro representam recebimentos financeiros, enquanto o vínculo `CashbackSale` explica a parcela promocional; não somar a emissão de crédito como receita adicional.

## Contratos e estados

`GET /api/checkout/sales/[id]/cashback?amountCents=0`: somente leitura, com autorização de venda e restrição do barbeiro à comanda integralmente própria. Obtém itens, cliente, publicação, lotes e hora do banco. Retorna saldo, próximo vencimento, base permitida, máximo, valor usado, parcela financeira, crédito previsto, compensação prevista, validade estimada e fingerprint da conferência. Não cria ator, conta, auditoria, reserva ou idempotência. Não contém CPF ou dados de contato.

`POST /api/checkout/sales/[id]/finalize`: contrato anterior preservado, com campo opcional `cashback: { amountCents, fingerprint }`. O fingerprint detecta mudança de venda/versão, itens, política, lotes disponíveis e recuperação. Não é autorização e não substitui revalidação. Chave idempotente continua no header existente. Nenhum método CASHBACK é aceito como pagamento financeiro enviado pelo navegador.

Na confirmação, a transação Serializable bloqueia tenant, caixa, venda e produtos. O primeiro lock é o mesmo das operações da Fase 1, serializando publicação/concessão/vencimento/consumo. Esse lock é conservador e reduz paralelismo por tenant; eventual otimização requer preservar a ordem e os testes de concorrência. Não há reservas persistidas em PENDING.

Depois de revalidar caixa, versão, itens, saldo, vencimentos e política, os serviços aplicam os pagamentos financeiros, marcam PAID e gravam a liquidação, débitos FEFO e concessão líquida. FEFO usa `expiresAt ASC, id ASC`. Cada débito identifica seu lote. O snapshot guarda política, bases, rateio e validade. Auditoria e idempotência usam o vínculo real da venda na mesma transação. Falha de qualquer etapa ou constraint diferida reverte o conjunto.

O replay ocorre antes de verificar novamente o saldo já consumido pela própria operação. Mesma chave com payload ou ator diferente retorna 409. Serializable pode produzir conflito transitório, tratado com os contratos seguros já existentes; não se repetem parcelas isoladas do trabalho financeiro.

Proprietário e assistente preservam as permissões do Checkout; barbeiro somente comanda integralmente própria. A concessão interna e a administração de políticas continuam exclusivas do proprietário. Cliente precisa estar cadastrado, ativo e no tenant. Venda anônima pode ser paga normalmente, sem cashback.

## Cancelamento

VOIDED/PENDING não movimentam benefícios. O cancelamento de PAID continua exclusivo do proprietário e integral. Não há exclusão de ledger nem alteração de lote.

- Débitos utilizados: cada um origina um novo lote de devolução vinculado ao lançamento original. Preserva política/snapshot e validade ainda vigente; caso vencida, recebe 30 dias a partir do relógio do banco. A auditoria registra prazo anterior, prazo restaurado e extensão aplicada.
- Concessão originada na venda: revoga somente o saldo residual. A parte já consumida vira `PENDING` no ledger separado de recuperação. Vencimento já processado não cria dívida.
- Geração futura: `OFFSET` compensa o passivo promocional antes de conceder crédito gastável.
- Cancelamento de venda que compensou recuperação: `OFFSET_REVERSAL`, único e vinculado ao offset original, restaura essa obrigação.
- Repetição com a mesma intenção devolve a resposta anterior; outra tentativa de cancelamento de venda encerrada continua recusada.

FKs compostas protegem tenant, conta, lote, venda, ator e reversão. Guards recusam UPDATE/DELETE e validam permissões atuais, saldo por lote, agregados, restaurações, auditoria e idempotência na mesma transação. A constraint diferida da venda também exige as compensações completas no cancelamento.

## Validação PostgreSQL concluída: cenários 1–7

Registro das execuções previamente autorizadas no banco descartável `cashback_fase2_validation`; não representa uma nova consulta ao banco. O último inventário confirmado possui **27 migrations ativas e concluídas, nenhuma pendente ou incompleta, e 27/27 checksums ativos iguais aos arquivos locais**. Tentativas históricas marcadas como revertidas permanecem no histórico; não contam como aplicações ativas.

| Cenário | Resultado confirmado | Evidência funcional |
| --- | --- | --- |
| 1 — Isolamento inferior e falha SQL | PASS | ReadCommitted e RepeatableRead recusados com `23514`; divisão por zero intencional em Serializable retornou `P2010`/`22012` e reverteu as fixtures. |
| 2 — PENDING e VOIDED | PASS | Sem settlement ou movimentos promocionais/financeiros para comanda descartada. |
| 3 — Pagamento parcial, replay e cancelamento | PASS | Venda PAID antes do checkpoint; R$ 60,00 financeiros + R$ 40,00 promocionais; concessão de R$ 1,80; concessão forjada de R$ 3,00 recusada; replay sem duplicação e cancelamento com compensações. |
| 4 — Integral, FEFO e desempate | PASS | Compra integralmente promocional gera zero; lote anterior obrigatório, inclusive empate por ID; comissão preservada. |
| 5 — Dois tenants reais | PASS | Cliente/venda estrangeiros recusados; FK cruzada `23503`; lote estrangeiro recusado com `23514` e mensagem específica; FKs compostas tenant-safe. |
| 6 — Recuperação e compensação futura | PASS | Cancelamento de origem já consumida cria recuperação pendente de R$ 3,00; concessão futura compensa R$ 3,00 e concede zero novo saldo. |
| 7 — Vencimento e restituição | PASS | Relógio PostgreSQL e polling limitado; consumo de R$ 5,00; crédito vencido restituído por exatamente 30 dias com snapshot original. |
| 8 — Concorrência real no saldo | **FAIL — execução única autorizada** | Chaves distintas conferidas; mesma chave/intenção retornou uma resposta bem-sucedida, em vez de duas; payload divergente não executado. Retidos 64 registros do tenant exclusivo. [Diagnóstico e inventário](cashback-fase2-cenario8-resultado.md). |

Os sete cenários aprovados usaram um worker, transação externa e rollback obrigatório. Os fluxos financeiros foram exercitados em Serializable; os isolamentos inferiores do cenário 1 foram usados exclusivamente para provar a recusa pelo banco. Após cada execução confirmada, o inventário independente retornou **zero fixtures retidas**, uma única Barbershop de bootstrap inalterada e todas as demais tabelas da aplicação vazias. O bootstrap histórico não é fixture retida dos testes de cashback. Auditorias, idempotências e movimentos dos cenários também foram revertidos. Histórico e checksums foram comparados antes/depois.

Esse inventário vazio corresponde aos cenários 1–7. Após a primeira execução ampliada, havia bootstrap mais 64 fixtures autorizadas, com duas vendas PAID, uma PENDING e saldo/projeção zero. A previsão antiga de 80/83 omitia o OPENING zero e o fluxo divergente não chegou a iniciar. Esse registro histórico permanece preservado. Na execução corrigida de 09/12/2026, a previsão já era 81/84: houve PASS com 81 novas fixtures em outro tenant; o total atual é bootstrap + 64 antigas + 81 novas. Nenhuma retenção foi apagada.

### Correções e integridade das migrations

| Migration | Estado registrado | Alteração |
| --- | --- | --- |
| `20261128120000_cashback_checkout` | Aplicada, checksum corrigido abaixo | Fundação da Fase 2. Antes da aplicação concluída, o CASE de `IS DISTINCT FROM` recebeu somente dois parênteses; compilação isolada comprovou a correção sintática. |
| `20261204120000_cashback_guard_alias_disambiguation` | Aplicada | Substitui somente `cashback_guard()`: alias SQL `l` virou `entry_lot`, removendo a ambiguidade `42702` com a variável composta `l`. |
| `20261204130000_cashback_sale_close_current_state` | Aplicada | Substitui somente `cashback_check_sale_close()`: relê Sale por tenant + ID, rejeita ausência e decide pelo estado atual. Preserva o trigger diferido e o UPDATE MVCC do pagamento. |

SHA-256 dos três arquivos:

```text
20261128120000_cashback_checkout
651b129667bf6094cfffc0383f4995b00d4da80338e4eec1e47ed12d044267ac
20261204120000_cashback_guard_alias_disambiguation
b75c4dc4534821690630ea1001a2d2c3e6304dfcf84e3765e168545d9f2b2583
20261204130000_cashback_sale_close_current_state
bebc747184aa2e0bc1ba235a9175bce5b22c670b5fc5a51a2d941f2e54c6336a
```

As 24 migrations anteriores à Fase 2 permanecem byte a byte iguais ao manifesto `tests/fixtures/cashback-checkout-migrations-before.json`. As migrations incrementais não reescrevem as já aplicadas. A regressão local da função de fechamento compara integralmente o corpo antigo e o novo, permitindo somente declaração/releitura da Sale atual, recusa de ausência e troca das decisões de `NEW.status`. FEFO, centavos, auditoria, idempotência, restituição, revogação, recuperação e reversão de offsets permanecem protegidos.

Correções somente de teste: Professional da fixture explicitamente ACTIVE; cenário 5 exige `Cashback lot unavailable` para a consulta tenant + lotId + accountId; assertion tenant-safe de PAID antes do checkpoint no cenário 3. A instrumentação preserva exceções originais em stderr sanitizado, sem substituir SQLSTATE ou assertions por sucesso genérico.

### Perda de retorno e recuperação autorizada

Uma chamada da ferramenta perdeu o retorno e seu runtime foi reiniciado antes de haver resultado confiável dos cenários 6 e 7. Não foi possível provar se aquela chamada executou algum cenário; ela permanece **inconclusiva**, sem alegação de PASS ou FAIL. Não houve reenvio automático. Após autorização explícita de possível repetição técnica, a recuperação confirmou ausência de processos anteriores, refez o preflight e executou uma vez o cenário 6; somente após PASS e inventário intacto executou uma vez o cenário 7. Ambos tiveram PASS confirmado. Essa recuperação não comprova que a chamada perdida não executou testes.

### Validação local anterior à execução ampliada do cenário 8, sem banco

Validação local concluída em 08/12/2026, sem conexão ao banco. **A ressalva é o lint global preexistente; não declarar a validação integral sem pendências.**

| Verificação | Resultado | Quantidade / observação |
| --- | --- | --- |
| Testes focados de cashback | PASS | 221 aprovados em 18 arquivos; zero falhas e zero ignorados. |
| Suíte local completa | PASS | 2.475 aprovados em 138 arquivos; zero falhas e zero ignorados; `tests/integration/**` explicitamente excluído. |
| Prisma format | PASS | Cópia temporária conferida antes; schema do worktree permaneceu byte a byte igual. |
| Prisma validate | PASS | Sem alteração de schema. |
| Prisma generate | PASS | Prisma Client 6.6.0 gerado. |
| TypeScript | PASS | `tsc --noEmit`. |
| Lint específico de cashback | PASS | 45 arquivos; zero erros e zero avisos. |
| Lint global | **FAIL preexistente** | 530 arquivos; 13 erros em nove arquivos e 15 avisos. Todos os arquivos com erros estão sem diferenças em relação ao HEAD. |
| Build oficial | PASS | `npm.cmd run build`, incluindo Prisma generate e build Next.js. |
| Git diff check | PASS | Avisos de conversão de finais de linha preexistentes não alteraram os arquivos. |

Erros do lint global, preservados fora do escopo documental:

| Arquivo | Erros | Regra |
| --- | ---: | --- |
| `custom.d.ts` | 3 | `@typescript-eslint/no-explicit-any` |
| `next.config.ts` | 1 | `@typescript-eslint/no-explicit-any` |
| `src/components/layout/nav-user.tsx` | 1 | `react-hooks/set-state-in-effect` |
| `src/components/ui/sidebar.tsx` | 1 | `react-hooks/purity` |
| `src/components/views/marketing-views.tsx` | 1 | `react-hooks/set-state-in-effect` |
| `src/features/barbershops/components/DeleteBarbershopDialog.tsx` | 2 | `react/no-unescaped-entities` |
| `src/features/services/components/services-view.tsx` | 2 | `react-hooks/set-state-in-effect` |
| `src/hooks/use-mobile.tsx` | 1 | `react-hooks/set-state-in-effect` |
| `tailwind.config.js` | 1 | `@typescript-eslint/no-require-imports` |

A primeira chamada da ferramenta durante a validação local perdeu o retorno; por isso os comandos locais foram retomados após conferir os processos. Os números acima correspondem à execução local posterior, com resultados recuperados de arquivos temporários. Não representam nova execução PostgreSQL. Os arquivos temporários de validação são removidos ao terminar a conferência.

Integridade local: 24/24 hashes anteriores à Fase 2 coincidem com o manifesto histórico; os 27 arquivos de migration permanecem byte a byte iguais aos capturados antes da validação. Produção, testes, schema, dependências e `.env` não foram editados. Somente três documentos foram escritos nesta consolidação; o inventário completo do worktree inclui 307 arquivos acumulados, nenhum staged, e não deve ser confundido com o escopo desta alteração documental.

Conferência final de processos: zero processos Node de testes/build/Prisma e zero listeners na porta 3000. Nenhum servidor foi iniciado. Nenhum commit ou push foi feito.

Prisma format deve ser conferido primeiro em cópia temporária; se houver diferença inesperada, interromper sem reformatar o schema do worktree. A suíte local exclui explicitamente `tests/integration/**` e remove do ambiente filho os opt-ins PostgreSQL. O build oficial é `npm.cmd run build` (`prisma generate && next build --webpack`). Nenhuma validação local autoriza conexão ao banco, deploy, política, concessão ou repetição dos cenários PostgreSQL.

### Limitações e próximos passos

- Os cenários 1–7 permanecem PASS de suas execuções anteriores; não foram repetidos. O cenário 8 corrigido passou em 09/12/2026, incluindo replay concorrente equivalente e payload divergente com 409 específico. O FAIL anterior continua no histórico. Uma execução controlada aprovada não certifica todas as intercalações nem prontidão de produção.
- O cenário 8 está em `tests/integration/benefits-checkout-concurrency-postgres.test.ts`. A autorização da execução corrigida foi consumida; qualquer repetição depende de nova autorização. Permanecem 64 fixtures antigas e 81 novas protegidas, em tenants separados. Não desativar guards nem limpar por SQL manual. O OPENING zero está contabilizado na previsão 81/84.
- O lock conservador por tenant limita paralelismo. Qualquer otimização precisa preservar ordem de locks, Serializable e atomicidade integral.
- Gift cards, fidelidade, assinaturas e validação contábil de produção permanecem fora desta entrega.
- A origem dos checksums históricos de `20260806222509_mobile_customer_catalog_foundation` e `20260924_add_tv_media` no banco legado continua dívida técnica independente; o banco novo não resolve essa investigação.
- O lint global precisa de uma entrega separada para os 13 erros preexistentes. Não corrigir esses arquivos ou enfraquecer regras de lint nesta consolidação documental.
- O roteiro [Neon novo e vazio](cashback-validacao-neon-vazio.md) registra a preparação histórica de 25 migrations. O script correspondente ainda fixa essa contagem e não serve como verificador do estado atual de 27 sem revisão separada. Não executar seus comandos automaticamente nem reaplicar migrations.
- Inventário final completo do worktree, separado por produção, migrations, testes, documentação e scripts: [consolidação final](cashback-fase2-inventario-final-worktree.md). O [inventário histórico anterior](cashback-fase2-inventario-worktree.md) permanece preservado. Alterações acumuladas de outras entregas não são atribuídas à Fase 2.

## Interface

Atualização de validação em 08/12/2026: a execução única do cenário 8 corrigido **não foi iniciada**. O preflight confirmou 27/27 checksums e contagens globais compatíveis com bootstrap + 64 fixtures, mas interrompeu na divergência do fingerprint do bootstrap. Resultado do cenário: **INCONCLUSIVO**; nenhum novo tenant ou fixture foi criado. A forma histórica de cálculo do hash ainda precisa ser comparada antes de afirmar alteração de dados. Ver [relatório do preflight corrigido](cashback-fase2-cenario8-corrigido-resultado.md). O FAIL histórico e as 64 fixtures anteriores continuam preservados; não houve nova disputa financeira.

Auditoria de 09/12/2026: os dois hashes do bootstrap foram reproduzidos sobre o mesmo registro; a divergência é exclusivamente de ordenação das chaves JSON. O hash histórico de migrations também foi reproduzido. Contagens, IDs sanitizados e campos arquivados das 64 fixtures coincidiram; não há snapshots completos antigos para certificar todos os seus campos. O cenário 8 continua sem nova execução. Ver [auditoria e proposta de fingerprints versionados](cashback-fase2-fingerprint-auditoria.md).

Execução posterior de 09/12/2026, após aceitação explícita da baseline prospectiva: **cenário 8 PASS**, três fluxos aprovados, 81 novas fixtures e nenhum registro inesperado. Os 64 fingerprints completos v2 permaneceram iguais antes/depois; isso não certifica retroativamente os campos ausentes no inventário antigo. Hashes v1 continuaram sendo comparados com v1. Ver [relatório atual](cashback-fase2-cenario8-v2-resultado.md).

Seção Cashback na comanda persistida: saldo e vencimento, valor máximo, usar máximo ou reduzir, não usar, parcela financeira e crédito previsto. Confirmações financeiras são invalidadas quando o valor de cashback muda; valores manuais continuam sujeitos à conferência. Atualiza apenas painel/resumo e comanda, sem skeleton global. Falha de saldo/política mantém o carrinho e exige nova conferência. Resposta incerta mantém a intenção original para replay. Depois do pagamento, mostra concessão e validade confirmadas.

O extrato distingue crédito concedido, utilização, vencimento e estorno, e informa recuperação pendente separadamente. Sem nova paleta, permissões de edição, campos sensíveis ou funcionalidades de gift card/fidelidade.
