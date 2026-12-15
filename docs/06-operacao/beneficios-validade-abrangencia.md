# Cashback: validade, geração e utilização independente

A migration `20261127120000_cashback_usage_scope` está somente preparada. Não foi
aplicada. A interface e as novas consultas dependem de sua aplicação futura,
mediante autorização separada. Não há consumo no Checkout nesta entrega.

## Semântica preservada

Antes deste incremento, `CashbackPolicyRevision.scope/targets` era a única regra
e filtrava tanto a geração quanto o uso simulado. Essa interpretação continua
valendo para revisões legadas, identificadas por `usageScope IS NULL`.

Em novas revisões:

- `scope/targets`: elegibilidade para GERAR cashback, incluindo exceções antigas;
- `usageScope/usageTargets`: permissão de UTILIZAÇÃO na Fase 2;
- compra mínima: condição de geração. A permissão de utilização independente tem
  sua própria base elegível, sem ser reduzida silenciosamente por uma exclusão
  de geração. As regras legadas mantêm o cálculo original, inclusive seu mínimo;
- gorjetas, pagamentos e comissões não são alterados nesta fase.

Uma revisão legada carregada na tela não recebe valores sugeridos no lugar de
seus dados. A utilização permanece marcada como histórica/compartilhada. Para
salvar uma nova revisão, o proprietário deve escolher explicitamente a nova
abrangência. Publicações anteriores e seus snapshots não são reinterpretados.

## Abrangências de utilização

ALL permite todos os produtos, serviços e combos; SERVICES permite serviços e
combos; PRODUCTS permite produtos; SELECTED exige pelo menos um item permitido.
As listas são tipadas por serviço, combo ou produto e preservam o tenant nas FKs.
IDs duplicados, inexistentes, inativos ou de outro tenant são recusados pelo
serviço. Os guards reforçam a composição, unicidade e imutabilidade no banco.

Na tela, SELECTED abre Itens permitidos, com pesquisa por nome/SKU, seleção
múltipla e remoção. Serviços/combos aparecem no grupo Serviços. Produtos exibem
o SKU real. Serviços e combos não têm código comercial no modelo atual: mostram
nome e tipo, sem inventar código ou expor UUID como código visual.

O resumo apresenta percentual, mínimo de geração, validade, itens permitidos e
teto de uso. A simulação apresenta bases separadas de geração/utilização e a
permissão do item escolhido. Um item pode gerar cashback e não aceitar saldo,
ou aceitar saldo sem gerar cashback. Exemplo hipotético não substitui escolha de
item quando houver uma lista de utilização selecionada.

## Validade e histórico

90 dias é somente sugestão para configuração inexistente. O prazo começa em
cada concessão, não na publicação da política nem na abertura da tela. A
simulação usa o instante do servidor e retorna grantedAt, expiresAt e timezone
operacional. São dias de 24 horas; a apresentação usa o fuso da barbearia.

O preview é uma previsão, não uma concessão: a data real será a da operação
confirmada. Concessões internas têm validade explícita informada pelo proprietário;
valor, motivo, prazo efetivo e política são registrados na operação auditada.

Lotes guardam expiresAt e ruleSnapshot imutáveis. Publicar outra validade ou
abrangência não executa UPDATE em lotes. O snapshot de versão 2 inclui
scopePurpose=GENERATION, usageScope e todos os itens permitidos. Para uma revisão
legada, a função continua produzindo exatamente a estrutura JSON anterior.

## Inventário estrutural

- 1 enum novo: CashbackUsageScope (ALL, SERVICES, PRODUCTS, SELECTED).
- 1 coluna nullable: CashbackPolicyRevision.usageScope; sem backfill/default.
- 1 tabela: CashbackUsageTarget, com PK, 5 FKs e 3 índices únicos.
- 1 CHECK que exige exatamente uma referência de catálogo por item.
- 2 funções novas: cashback_usage_guard e cashback_usage_consistency.
- 3 triggers novos: criação de política, proteção dos itens e consistência diferida.
- 1 função substituída: cashback_rule_snapshot, preservando assinatura e legado.

O guard financeiro cashback_guard não é substituído. Sua comparação imutável de
JSON já protege a nova coluna contra UPDATE. Novos itens só podem ser inseridos
na criação de seu rascunho, na mesma transação. A auditoria/idempotência do
agregado continua exigida pelo mecanismo existente. SELECTED vazio falha na
validação diferida e não pode ser publicado.

As 23 migrations anteriores permanecem byte a byte intactas; os hashes estão
fixados no teste de regressão. Nenhum SQL de backfill, seed ou reparo foi criado.
Testes PostgreSQL permanecem opt-in e exigem a nova migration aplicada antes da
execução futura. Não foram executados nesta entrega.

Replays de criação anteriores à separação mantêm o formato de request e a resposta
originais. Uma requisição nova com o formato legado é recusada com conflito seguro
e orientação de configurar a utilização, sem criar uma política compartilhada.

## Validação local

108 testes focados aprovados; suíte local de 2.362 testes aprovada com arquivos
PostgreSQL excluídos. Prisma format/validate/generate, TypeScript, lint e build
webpack concluídos. git diff --check sem erros. Nenhum banco acessado e nenhuma
migration aplicada; não houve execução de teste PostgreSQL, commit ou push.
