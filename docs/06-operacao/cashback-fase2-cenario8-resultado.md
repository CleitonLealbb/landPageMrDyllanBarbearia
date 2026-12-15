# Cashback Fase 2: resultado da execução ampliada do cenário 8

Data: 08/12/2026. **Resultado: FAIL confirmado.** Um worker, uma execução do teste, sem retry financeiro pelo harness ou pelo teste. Retenção parcial autorizada, exclusivamente no banco descartável `cashback_fase2_validation`. Nenhum cenário 1–7 foi executado nesta chamada.

Tenant exclusivo completo:

```text
CASHBACK_CHECKOUT_RACE_91cf19e7-5ec8-4bcc-bcf4-82576f64f2b6:tenant
```

Prefixo exclusivo: `CASHBACK_CHECKOUT_RACE_91cf19e7-5ec8-4bcc-bcf4-82576f64f2b6`. Os registros serão descartados junto com a branch Neon; não houve DELETE, TRUNCATE, contorno de guard ou reparo.

## Pré-condições e controle de execução

- Host e banco corresponderam exatamente às variáveis autorizadas; destinos locais, `neondb`, `postgres` e banco divergente recusados pelo guard. Nenhuma URL ou credencial registrada aqui.
- 27 migrations ativas/concluídas, nenhuma pendente/incompleta, 27/27 SHA-256 ativos iguais aos arquivos locais.
- Antes: uma Barbershop de bootstrap e zero linhas em todas as demais tabelas da aplicação; zero processos anteriores de teste e nenhum servidor na porta 3000.
- Uma chamada anterior do comando temporário falhou no import ESM por caminho Windows, antes de Prisma/teste/transação. O diário comprovou `executionStarted: false`. Sob autorização específica, somente esse import recebeu `pathToFileURL(...).href`; importação local `file:` validada antes da execução real.
- O teste ampliado iniciou uma única vez após o preflight aprovado. A falha foi recebida e preservada; não houve reenvio ou reaplicação.
- Cada disputa usou dois PrismaClient independentes. Foram observados dois backends e dois IDs de transação distintos, ambos lendo saldo de 10.000 centavos antes da barreira e do lock do tenant. Isolamento configurado e efetivo: Serializable.

## Resultado por fluxo

| Fluxo | Resultado | Evidência |
| --- | --- | --- |
| Chaves distintas | PASS nas assertions alcançadas | Uma chamada rejeitada e uma confirmada; uma venda PAID, outra PENDING; um settlement e um débito, saldo zero, resposta vencedora conferida com idempotência persistida. Aborto `40P01` da perdedora não foi contado como sucesso. |
| Mesma chave e mesma intenção | FAIL | Uma resposta fulfilled e uma rejected; esperado duas fulfilled equivalentes. O banco reteve uma única finalização para `:pay:same`, não duas operações financeiras. As assertions seguintes de equivalência de respostas não foram alcançadas. |
| Mesma chave e intenção divergente | NÃO EXECUTADO | Interrupção imediata após a assertion do segundo fluxo. Não existe venda `:create:divergent` nem concessão `:grant:divergent`. |

## Exceções originais e limites do diagnóstico

Assertion: `assert_same_key_both_replies_and_single_persisted_operation`. Classe: `AssertionError`. Mensagem: `expected [ { status: 'fulfilled', …(1) } ] to have a length of 2 but got 1`. Expected: **2**; actual: **1**; operator: não disponibilizado (`null`). A última operação registrada no evento da assertion foi `CheckoutIdempotency.create`; isso **não indica falha SQL nessa operação**, pois pertence ao caminho observado da vencedora.

Na chamada concorrente abortada, a exceção original foi `PrismaClientKnownRequestError`, operação `raw.queryRaw`, código Prisma `P2010`, SQLSTATE/meta.code `40P01`, mensagem PostgreSQL `ERROR: deadlock detected`. O observador do cliente classificou como falha na **callback**, não no commit. Função/trigger/constraint não foram identificados no erro. Os registros de transação também mostram uma transação posterior de leitura/replay concluída na perdedora; isso não foi declarado um commit financeiro nem usado para transformar sua resposta rejeitada em sucesso.

A causa raiz da ausência de replay bem-sucedido ainda precisa de auditoria específica. Não foi demonstrado aqui se a leitura de replay antecedeu o commit vencedor. Não corrigir por suposição nem repetir o cenário.

Diagnósticos preservados, sem SQL completo, credenciais ou IDs de clientes completos:

```json
[
  {
    "event": "original_operation_exception",
    "stage": "same_key_same_intention",
    "operation": "raw.queryRaw",
    "assertion": null,
    "configuredIsolation": "Serializable",
    "effectiveIsolation": "serializable",
    "client": "b",
    "kind": "PrismaClientKnownRequestError",
    "message": "\nInvalid `prisma.$queryRaw()` invocation:\n\n\nRaw query failed. Code: `40P01`. Message: `ERROR: deadlock detected\nDETAIL: Process 860 waits for ShareLock on transaction 493578; blocked by process 792.\nProcess 792 waits for ShareLock on transaction 493577; blocked by process 860.\nHINT: See server log for query details.`",
    "databaseMessage": "ERROR: deadlock detected\nDETAIL: Process 860 waits for ShareLock on transaction 493578; blocked by process 792.\nProcess 792 waits for ShareLock on transaction 493577; blocked by process 860.\nHINT: See server log for query details.",
    "prismaCode": "P2010",
    "sqlstate": "40P01",
    "metaCode": "40P01",
    "constraint": null,
    "responsibleObjects": [],
    "expected": null,
    "actual": null,
    "operator": null
  },
  {
    "event": "original_failure_before_final_inventory",
    "stage": "assert_same_key_both_replies_and_single_persisted_operation",
    "operation": "CheckoutIdempotency.create",
    "assertion": "assert_same_key_both_replies_and_single_persisted_operation",
    "configuredIsolation": "Serializable",
    "effectiveIsolation": "serializable",
    "client": "a",
    "kind": "AssertionError",
    "message": "expected [ { status: 'fulfilled', …(1) } ] to have a length of 2 but got 1",
    "databaseMessage": null,
    "prismaCode": null,
    "sqlstate": null,
    "metaCode": null,
    "constraint": null,
    "responsibleObjects": [],
    "expected": 2,
    "actual": 1,
    "operator": null
  }
]
```

## Inventário independente por tabela

O observador consultou as linhas confirmadas depois do encerramento do teste, sem depender das respostas dos commits, da variável de fixture ou de um indicador local `created`. Antes havia **1** linha da aplicação; depois há **65**: o mesmo bootstrap e **64 registros retidos** do tenant exclusivo.

| Tabela | Antes | Depois | Retidos | IDs abreviados / chaves | Finalidade |
| --- | ---: | ---: | ---: | --- | --- |
| `Appointment` | 0 | 0 | 0 | — | Sem registros criados |
| `AppointmentItem` | 0 | 0 | 0 | — | Sem registros criados |
| `AppointmentServiceComponent` | 0 | 0 | 0 | — | Sem registros criados |
| `Barbershop` | 1 | 2 | 1 | id=CASHBACK...tenant | Tenant exclusivo do teste; bootstrap excluido da retencao |
| `BarbershopCustomer` | 0 | 1 | 1 | id=49b3e279...5bf404 | Cliente administrativo exclusivo |
| `BarbershopUser` | 0 | 1 | 1 | id=45e3e2c5...16d91b | Vinculo do ator com o tenant |
| `CashMovement` | 0 | 1 | 1 | id=d223cf74...296483 | OPENING de R$ 0,00; nao e recebimento de venda |
| `CashRegister` | 0 | 1 | 1 | id=ec8a5417...129e99 | Caixa fisico exclusivo |
| `CashSession` | 0 | 1 | 1 | id=b7abf61b...f44b61 | Sessao OPEN com abertura zero |
| `CashbackAccount` | 0 | 1 | 1 | id=6848b976...650f41 | Conta e projecao do cliente, saldo zero |
| `CashbackEntry` | 0 | 4 | 4 | id=20791415...703819; id=7954f147...cf29df; id=de145cf2...d9c2e5; id=e6fc7090...b68e91 | Duas GRANT e duas REDEMPTION de R$ 100,00 |
| `CashbackLot` | 0 | 2 | 2 | id=2a62b3c3...d00629; id=f8faeb77...4dbf8a | Duas concessoes internas de R$ 100,00, ambas consumidas |
| `CashbackPolicyRevision` | 0 | 1 | 1 | id=3a3a8906...cf9e0e | Politica de 3%, uso maximo 100%, publicada na fixture |
| `CashbackPolicyTarget` | 0 | 0 | 0 | — | Sem registros criados |
| `CashbackRecoveryEntry` | 0 | 0 | 0 | — | Sem recuperacao ou estorno neste cenario |
| `CashbackSale` | 0 | 2 | 2 | id=cea039fa...84e66e; id=ebb17a3e...3d97c5 | Duas liquidacoes confirmadas, sem geracao nova |
| `CashbackUsageTarget` | 0 | 0 | 0 | — | Sem registros criados |
| `CheckoutActor` | 0 | 11 | 11 | id=0517734d...d00b1a; id=166688a1...7f887a; id=17e5c67b...a22d8c; id=531bb2c9...6ba60c; id=637b49bf...5349ba; id=7f4105b3...444c3f; id=900d2ddd...a17367; id=d45cd784...714360; id=d51be01b...ea2788; id=e89a239b...f94a4b; id=e9298274...123fb9 | Onze snapshots de atores das operacoes confirmadas |
| `CheckoutAuditEvent` | 0 | 11 | 11 | id=008f83a3...e692a1; id=1aa662fe...150181; id=2b719c1c...cb3cbb; id=39279d30...a48fb3; id=402cfbb6...d7cb46; id=62bbe7a4...335d4f; id=7425edaa...3abee4; id=8e46ee0c...405105; id=c66664a2...1509ac; id=cf7bc593...b27728; id=dd4561d6...d37917 | Onze auditorias das operacoes confirmadas |
| `CheckoutIdempotency` | 0 | 11 | 11 | id=05608ab7...274293; id=2353d811...2521d2; id=2496d992...29f877; id=2fe879a9...0d98e6; id=4d82c751...f4ad0d; id=b4a0b870...e61e9a; id=c6ab388b...3094c1; id=ce77f355...e47d39; id=d778921b...df8d27; id=de0f5ee6...018dd1; id=e33d5f4e...a04c40 | Onze intencoes confirmadas; duas sale.finalize |
| `CommissionEntry` | 0 | 2 | 2 | id=97d6462b...e2e30c; id=c2ef62a5...3c6a0a | Duas EARNED, base R$ 100,00 e comissao R$ 40,00 cada |
| `CustomerAccount` | 0 | 0 | 0 | — | Nenhuma conta de cliente criada automaticamente |
| `InventoryBalance` | 0 | 0 | 0 | — | Sem registros criados |
| `InventoryMovement` | 0 | 0 | 0 | — | Sem registros criados |
| `Payment` | 0 | 0 | 0 | — | Nenhum pagamento financeiro criado |
| `Product` | 0 | 0 | 0 | — | Sem registros criados |
| `ProductCategory` | 0 | 0 | 0 | — | Sem registros criados |
| `Professional` | 0 | 1 | 1 | id=7a410463...6785a7 | Profissional ACTIVE da fixture |
| `ProfessionalService` | 0 | 1 | 1 | barbershopId=CASHBACK...tenant, professionalId=7a410463...6785a7, serviceId=59ef9555...26b96b | Habilitacao tenant-safe do profissional |
| `Sale` | 0 | 3 | 3 | id=05624b47...d257eb; id=54e00385...04cf40; id=b6c91ad2...d28a9c | Duas PAID e uma PENDING |
| `SaleItem` | 0 | 3 | 3 | id=23927eea...33b742; id=6097f8bc...5d8fe5; id=6bd2bd46...beef9a | Snapshots de itens das tres comandas |
| `SaleServiceComponent` | 0 | 3 | 3 | id=60473d8c...68ed7e; id=60e25d8b...656d22; id=e56d1841...28adec | Snapshots executaveis dos servicos |
| `SaleTip` | 0 | 0 | 0 | — | Sem registros criados |
| `ScheduleCalendar` | 0 | 0 | 0 | — | Sem registros criados |
| `ScheduleDateException` | 0 | 0 | 0 | — | Sem registros criados |
| `ScheduleEntry` | 0 | 0 | 0 | — | Sem registros criados |
| `ScheduleExceptionWindow` | 0 | 0 | 0 | — | Sem registros criados |
| `ScheduleWeeklyWindow` | 0 | 0 | 0 | — | Sem registros criados |
| `Service` | 0 | 1 | 1 | id=59ef9555...26b96b | Servico de R$ 100,00 |
| `ServiceCategory` | 0 | 0 | 0 | — | Sem registros criados |
| `ServicePackage` | 0 | 0 | 0 | — | Sem registros criados |
| `ServicePackageItem` | 0 | 0 | 0 | — | Sem registros criados |
| `TvMedia` | 0 | 0 | 0 | — | Sem registros criados |
| `User` | 0 | 1 | 1 | id=CASHBACK...:owner | Ator proprietario ficticio, explicito da fixture |

### Diferença para a previsão de 80/83

O total de 64 fica 16 abaixo de 80 e 19 abaixo de 83. O terceiro fluxo não foi executado, portanto faltam sua concessão, venda, itens, finalização e registros de suporte. Além disso, a previsão do teste omitiu um registro obrigatório: `CashMovement` **OPENING de 0 centavos** da sessão exclusiva. Ele foi confirmado por leitura, sem saleId/paymentId, e corresponde a `openCash()`; não é recebimento financeiro ou alteração de dados preexistentes.

Pelo fluxo atual, o parcial dos dois primeiros casos possui 63 registros previstos mais essa abertura = **64**. A projeção estrutural de todos os três fluxos seria 81/84 com a abertura; isso não foi executado nem validado. A assertion e o inventário de teste que esperam zero CashMovement não foram alcançados e permanecem inalterados; qualquer correção exige nova autorização.

Não houve registro fora do tenant exclusivo. O OPENING é um desvio da previsão, explicado pelo contrato já existente; os demais quantitativos inferiores representam execução parcial, não limpeza.

## Estado financeiro confirmado

| Venda | ID abreviado | Estado | Total | Uso de cashback | Idempotência final |
| --- | --- | --- | ---: | ---: | --- |
| `:create:first` | `54e00385...04cf40` | PENDING | 10000 centavos | 0 centavos | Nenhuma |
| `:create:second` | `b6c91ad2...d28a9c` | PAID | 10000 centavos | 10000 centavos | `:pay:1` (HTTP 200) |
| `:create:same` | `05624b47...d257eb` | PAID | 10000 centavos | 10000 centavos | `:pay:same` (HTTP 200) |

- Concessões internas: **20.000 centavos** em dois lotes.
- Consumo: **20.000 centavos** em duas REDEMPTION; os dois lotes têm saldo residual zero.
- Ledger e projeção: **0 centavos**, sem saldo negativo. Uma conta para um cliente do mesmo tenant.
- Dois CashbackSale, cada um com uso de 10.000 centavos e geração/concessão/recuperação zero. Nenhum lote automático ou settlement duplicado.
- Nenhum Payment financeiro. Um OPENING de caixa de zero centavos, sessão OPEN.
- Duas comissões EARNED: base total 20.000 centavos, valor total 8.000 centavos, preservando a base de serviços.
- Onze atores, onze auditorias e onze idempotências confirmadas. Para cada uma das duas vendas pagas, uma única idempotência `sale.finalize`, uma auditoria de finalização e resposta persistida com o ID/status PAID corretos.
- A igualdade das duas respostas concorrentes da segunda disputa **não passou**. Não confundir ausência de dupla liquidação com sucesso do contrato de replay concorrente.

Lotes e ledger:

```json
{
  "lots": [
    {
      "id": "f8faeb77...4dbf8a",
      "accountId": "6848b976...650f41",
      "sourceSaleId": null,
      "amountCents": 10000,
      "createdAt": "2026-12-08T23:49:40.671Z",
      "expiresAt": "2027-12-08T23:49:03.768Z",
      "remainingCents": 0
    },
    {
      "id": "2a62b3c3...d00629",
      "accountId": "6848b976...650f41",
      "sourceSaleId": null,
      "amountCents": 10000,
      "createdAt": "2026-12-08T23:49:21.678Z",
      "expiresAt": "2027-12-08T23:49:17.928Z",
      "remainingCents": 0
    }
  ],
  "entries": [
    {
      "id": "7954f147...cf29df",
      "accountId": "6848b976...650f41",
      "lotId": "2a62b3c3...d00629",
      "saleId": null,
      "kind": "GRANT",
      "amountCents": 10000
    },
    {
      "id": "20791415...703819",
      "accountId": "6848b976...650f41",
      "lotId": "2a62b3c3...d00629",
      "saleId": "b6c91ad2...d28a9c",
      "kind": "REDEMPTION",
      "amountCents": 10000
    },
    {
      "id": "e6fc7090...b68e91",
      "accountId": "6848b976...650f41",
      "lotId": "f8faeb77...4dbf8a",
      "saleId": null,
      "kind": "GRANT",
      "amountCents": 10000
    },
    {
      "id": "de145cf2...d9c2e5",
      "accountId": "6848b976...650f41",
      "lotId": "f8faeb77...4dbf8a",
      "saleId": "05624b47...d257eb",
      "kind": "REDEMPTION",
      "amountCents": 10000
    }
  ],
  "accounts": [
    {
      "id": "6848b976...650f41",
      "customerId": "49b3e279...5bf404",
      "postedBalanceCents": 0
    }
  ],
  "movements": [
    {
      "id": "d223cf74...296483",
      "kind": "OPENING",
      "amountCents": 0,
      "saleId": null,
      "paymentId": null,
      "cashSessionId": "b7abf61b...f44b61",
      "openingBalanceCents": 0,
      "sessionStatus": "OPEN"
    }
  ],
  "confirmedFinalizations": [
    {
      "id": "c6ab388b...3094c1",
      "key": ":pay:1",
      "saleId": "b6c91ad2...d28a9c",
      "responseStatus": 200,
      "responseSaleId": "b6c91ad2...d28a9c",
      "responseSaleStatus": "PAID",
      "usedCents": "10000",
      "saleStatus": "PAID",
      "auditCount": 1
    },
    {
      "id": "ce77f355...e47d39",
      "key": ":pay:same",
      "saleId": "05624b47...d257eb",
      "responseStatus": 200,
      "responseSaleId": "05624b47...d257eb",
      "responseSaleStatus": "PAID",
      "usedCents": "10000",
      "saleStatus": "PAID",
      "auditCount": 1
    }
  ]
}
```

## Integridade e pendências

Bootstrap e todos os dados preexistentes permaneceram inalterados por comparação de hashes/contagens externas ao tenant. Histórico completo de migrations inalterado, 27 ativas/concluídas e 27/27 checksums corretos; duas tentativas históricas revertidas permanecem no histórico. Nenhum deploy, resolve, migration, db push, seed, reparo ou limpeza foi executado.

Nenhum teste, produção, schema, migration, dependência ou `.env` foi alterado durante esta execução. Somente documentação operacional e inventário serão atualizados com este resultado confiável. Nenhum commit Git, push ou servidor foi iniciado.

Próximos passos, sem executar: auditoria do replay concorrente após aborto; revisão autorizada da previsão/assertion de OPENING; nova autorização antes de qualquer correção ou repetição. O banco agora possui fixtures protegidas retidas; não satisfaz mais o preflight de banco sem fixtures.

Inventário estruturado e diagnósticos completos sanitizados: [JSON da execução](cashback-fase2-cenario8-inventario.json).

Conferência final de processos: **zero processos de teste/comando temporário e zero servidores na porta 3000**. Todos os clientes utilizados pelos observadores foram desconectados.
