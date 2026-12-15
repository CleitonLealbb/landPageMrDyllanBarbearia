# Benefícios do Cliente — Fase 1

Entrega local: políticas de cashback, simulação, publicação, concessão interna,
lotes, ledger, saldo reconstruível e extrato. A migration não foi aplicada e os
testes PostgreSQL são opt-in. Não há geração por vendas nem consumo no Checkout.

## Inventário da migration

`20261126120000_customer_cashback_foundation` adiciona:

- 5 tabelas: CashbackPolicyRevision, CashbackPolicyTarget, CashbackAccount,
  CashbackLot e CashbackEntry;
- 3 enums: CashbackScope, CashbackTargetMode e CashbackEntryKind;
- 18 FKs, com tenant nas referências operacionais;
- 12 índices adicionais aos 5 índices das PKs;
- 6 CHECKs;
- 5 funções: cashback_require_owner, cashback_rule_snapshot, cashback_guard,
  cashback_project_entry e cashback_consistency;
- 10 triggers: 5 guards, 4 constraints diferidas e 1 projeção do ledger.

Não substitui funções antigas, não altera vendas ou pagamentos, não realiza
backfill e não concede créditos retroativos. Os 22 SQLs anteriores estão fixados
por SHA-256 em `tests/fixtures/benefits-migrations-before.json`.

## Políticas e decisões comerciais

Os padrões sugeridos são 300 pontos-base (3%), validade de 90 dias, mínimo de
3.000 centavos e teto de utilização de 5.000 pontos-base (50%). Não são ativados
automaticamente: o proprietário salva uma revisão completa e depois publica.

Rascunho persistido é imutável. Editar significa criar outra revisão. Publicar
altera somente os metadados de publicação. A publicação exige a revisão vigente
esperada e o mesmo lock de tenant usado pelas demais escritas do módulo.

A abrangência distingue serviços/combos, produtos ou ambos. Sem inclusões,
aplicam-se os itens da abrangência menos as exclusões; com inclusões, somente
os explicitamente incluídos. Itens devem pertencer ao tenant e estar ativos na
criação, simulação e publicação. O histórico inicial retorna as últimas 50 revisões;
a política vigente é consultada separadamente para não desaparecer atrás de rascunhos.

A simulação é informativa e não cria atores, reservas, auditoria ou idempotência.
O valor informado é uma hipótese, não uma cotação de venda. O teto da simulação
depende de saldo anterior; consumir benefícios futuramente poderá reduzir a
geração. Compra abaixo do mínimo não qualifica a simulação de geração/utilização.
Nenhuma dessas simulações concede dinheiro ao cliente.

## Concessão e saldo

Somente proprietário com vínculo atual pode conceder. Exige cliente ativo,
política publicada, valor positivo, motivo e validade explícita de 1 a 3.650 dias.
Validade é um prazo de dias de 24 horas a partir da concessão; o extrato apresenta
as datas no fuso operacional do tenant. A expiração é exclusiva: no instante de
`expiresAt`, o lote deixa de estar disponível.

A concessão cria o lote e um lançamento GRANT, além de ator, auditoria e
idempotência, na mesma transação Serializable. Não cria User, CustomerAccount,
Sale ou Payment. O snapshot preserva a política e as decisões aprovadas:
cashback não reduz comissão; recuperação futura somente com cashback futuro;
restauração futura de lote vencido recebe 30 dias. Os dois últimos fluxos não
são executados nesta fase, pois ainda não existe consumo/cancelamento integrado.

O ledger é append-only. A projeção `postedBalanceCents` só pode ser alterada pelo
trigger de lançamento e é conferida contra o ledger ao final da transação. O
extrato reconstrói o saldo e recusa projeção divergente, sem corrigi-la em silêncio.
Créditos vencidos ficam indisponíveis mesmo antes de gerar EXPIRATION. Um endpoint
explícito do proprietário processa esse vencimento por lote; não foi criado job
automático. A unicidade lote/natureza impede concessão ou vencimento duplicado.
Todos os timestamps dos novos modelos usam TIMESTAMPTZ(3), sem depender do fuso
da conexão PostgreSQL para comparar concessão e vencimento.

Não existe endpoint para editar/apagar lançamentos ou saldo. Reversão de consumo,
recuperação pendente e compensação com cashback futuro ficam para a Fase 2.

## API e autorização

- GET/POST `/api/benefits/cashback/policies`: proprietário; consulta/criação.
- POST `/api/benefits/cashback/preview`: proprietário; somente leitura.
- POST `/api/benefits/cashback/policies/[id]/publish`: proprietário;
  `expectedPublishedRevision` e Idempotency-Key.
- GET `/api/customers/[id]/benefits?page=1&pageSize=20`: proprietário/assistente,
  somente cliente do tenant; máximo de 50 lançamentos por página.
- POST `/api/customers/[id]/benefits/grants`: proprietário; amountCents,
  validityDays, reason e Idempotency-Key.
- POST `/api/customers/[id]/benefits/lots/[lotId]/expire`: proprietário;
  Idempotency-Key e lote vencido pertencente ao cliente.

Barbeiro e administrador global não recebem acesso implícito. Assistente não
recebe motivo interno de concessões no extrato. Identidade, tenant e papel vêm
da sessão e são revalidados pelo serviço; permissões também existem no handler.
DTOs são explícitos e as respostas privadas usam no-store.

As mutações bloqueiam o tenant, validam a identidade atual e usam a infraestrutura
existente de auditoria/idempotência sem saleId fictício. A primeira resposta e o
replay passam pela mesma serialização JSON. Payload divergente retorna 409.
Retry de transação inteira é limitado a três tentativas para 40001/40P01; erros
de integridade não são tratados como retry transitório. Unique conflicts podem
reproduzir o resultado já confirmado da mesma chave em uma transação nova.

Os guards diferidos exigem auditoria e idempotência correspondentes ao ator,
entidade e operação, com xmin da mesma transação. Não basta um evento histórico
com nome semelhante.

## Interface

- `/dashboard/configuracoes/beneficios`: proprietário; rascunho, elegibilidade,
  simulação, publicação e histórico.
- Ficha de Clientes: saldo, próximos vencimentos, extrato paginado e concessão.

Se salvar funcionar e publicar falhar, a tela conserva o identificador da revisão
e permite retomar. Uma intenção incerta reutiliza sua chave. A interface usa os
componentes e tokens existentes e informa que o Checkout ainda não utiliza cashback.

## Validação PostgreSQL futura — NÃO executada nesta entrega

A migration precisa estar aplicada por autorização separada antes do teste.
O teste não aplica DDL, migration ou seed. Usa URL explícita, imports dinâmicos,
desabilita descoberta de .env no cliente e nunca importa o singleton.

No PowerShell autorizado, após definir a URL temporária sem compartilhá-la:

```powershell
$env:BENEFITS_POSTGRES_CONFIRM = 'DISPOSABLE_NEON'
$env:BENEFITS_POSTGRES_HOST = '<host exato da branch descartável autorizada>'
$env:BENEFITS_POSTGRES_URL = $env:DATABASE_URL
npx.cmd vitest run tests/integration/benefits-postgres.test.ts --maxWorkers=1 --pool=forks
```

O teste exige correspondência exata URL/host e recusa opções de conexão não
permitidas. Os cenários comuns terminam em rollback e verificam ausência das
fixtures. O cenário com dois clientes independentes fica ignorado salvo se houver
autorização explícita para retenção, pois os guards proíbem DELETE histórico:

```powershell
# Somente após autorizar retenção na branch descartável:
$env:BENEFITS_POSTGRES_ALLOW_RETAINED = 'YES'
npx.cmd vitest run tests/integration/benefits-postgres.test.ts --maxWorkers=1 --pool=forks
```

Esse cenário inventaria tabelas, contagens e IDs das fixtures exclusivas no finally;
o descarte é feito junto com a branch, sem contornar triggers para limpeza.

```powershell
Remove-Item Env:BENEFITS_POSTGRES_URL -ErrorAction SilentlyContinue
Remove-Item Env:BENEFITS_POSTGRES_HOST -ErrorAction SilentlyContinue
Remove-Item Env:BENEFITS_POSTGRES_CONFIRM -ErrorAction SilentlyContinue
Remove-Item Env:BENEFITS_POSTGRES_ALLOW_RETAINED -ErrorAction SilentlyContinue
```

Ainda requer validação real do SQL, concorrência e comportamento visual autenticado
após aplicação autorizada da migration. Nenhum resultado local substitui essa etapa.

## Validações locais desta entrega

- Prisma format, validate e generate: concluídos com Prisma Client 6.6.0.
- Testes focados do módulo: 61 aprovados; 13 PostgreSQL ignorados por opt-in.
- Suíte completa: 2.315 aprovados; 75 ignorados; nenhuma falha.
- TypeScript, build webpack, lint dos arquivos envolvidos e git diff --check:
  aprovados.
- SHA-256: as 22 migrations anteriores permanecem byte a byte intactas.
- Nenhum banco acessado, nenhuma migration aplicada, nenhum commit/push.
- Servidor não iniciado automaticamente.
