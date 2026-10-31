# Agenda operacional — Subfase B

Serviços administrativos em `src/lib/agenda`, com Prisma injetável via
`createAgendaServices(client)`. Somente a fachada `production.ts` importa o
singleton. Os handlers usam a fachada e os parâmetros assíncronos do Next 16.
Não há interface nova nesta entrega.

## Pré-requisito estrutural

A migration incremental `20261030120000_agenda_barber_self_booking` substitui
somente `agenda_guard_appointment()` e `agenda_guard_entry()`, preservando
assinaturas, triggers, GiST, auditoria e guards financeiros. Nenhuma das 16
migrations anteriores ou o schema Prisma é alterado. Não há backfill.

A criação própria exige ator USER, vínculo BARBER atual no tenant e Professional
ativo cujo `userId` corresponde ao usuário. Identidade profissional legada sem
usuário pode continuar confirmando/iniciando a própria agenda e gerenciando
bloqueios próprios futuros, mas não satisfaz o requisito de criação própria.

O Appointment e a primeira ScheduleEntry são criados na transação raiz, sem
savepoints. O guard confere a versão inicial, o mesmo autor/profissional,
ausência de reserva anterior, duração exata e o `xmin` da transação atual.
ScheduleEntry é a fonte normalizada do início/fim; Appointment guarda a duração.
UPDATE/liberação/reagendamento dessa reserva por BARBER continuam proibidos.

## Autenticação e permissões

Tenant, usuário e papel vêm exclusivamente da sessão autenticada. Corpo, query
e headers não concedem identidade nem escopo. Serviços revalidam tenant ativo,
vínculo atual e perfil próprio ativo; escritas também bloqueiam os profissionais
afetados em ordem estável. CheckoutActor é histórico, não autorização permanente.

| Operação | Proprietário | Assistente | Barbeiro |
| --- | --- | --- | --- |
| Consultar/bootstrap | Tenant | Tenant | Somente próprio |
| Criar atendimento | Qualquer profissional ativo habilitado | Idem | Próprio, com usuário vinculado |
| Editar antes do início | Sim | Sim, sem duração especial | Não |
| Confirmar/iniciar | Sim | Sim | Somente próprio |
| Cancelar/marcar falta | Sim | Sim | Não |
| Criar/liberar BLOCK | Qualquer profissional do tenant | Idem | Próprio e futuro |
| Ajustar duração | Com motivo | Não | Não |
| Criar/recuperar comanda | Sim | Sim | Atendimento próprio |

Notas internas, contato do cliente e motivos administrativos não são retornados
nos detalhes do barbeiro. Não são expostos credenciais, tokens, e-mails de contas,
comissões internas ou objetos Prisma brutos.

## Leitura

Todas as respostas usam `Cache-Control: private, no-store`. GETs não criam
atores, auditoria, idempotência, calendários ou qualquer outro registro.

* `GET /api/agenda/bootstrap?date=YYYY-MM-DD&customerQuery=...`
* `GET /api/agenda/appointments?from=YYYY-MM-DD&to=YYYY-MM-DD&professionalId=...&status=...&page=1&pageSize=50`
* `GET /api/agenda/appointments/[id]`

`to` é exclusivo; períodos de 1 a 31 dias. Paginação estável por criação/ID,
`pageSize` entre 1 e 100, `page` até 10.000, com `hasMore`. Reservas históricas
liberadas continuam pesquisáveis; o descarte/cancelamento não oculta o atendimento.
Detalhes retornam até 100 reservas mais recentes e 10 vínculos de vendas,
com `entriesHasMore`/`salesHasMore`. Itens ativos/componentes têm limite explícito
de 50; dados acima do limite geram conflito em vez de uma representação parcial.

Bootstrap retorna timezone, permissões efetivas, vínculo próprio, profissionais
ativos permitidos, serviços/combos ativos e habilitados, disponibilidade publicada,
primeira página dos atendimentos e bloqueios ativos do dia. Atendimentos adicionais
são consultados pela rota paginada. Limites: 100 profissionais, 500 serviços,
500 combos e 500 bloqueios; excesso retorna conflito explícito, sem truncamento
silencioso do catálogo. Clientes não são carregados sem busca: termo normalizado
de 3 a 100 caracteres, até 20 resultados, apenas ID e nome do vínculo ativo local.

## Escrita

Todas exigem `Idempotency-Key` (1–200 caracteres alfanuméricos ou `._:-`) e
`expectedVersion`. Na criação, `expectedVersion` é exatamente zero. Campos
desconhecidos são rejeitados; corpo limitado a 64 KiB. Não existe DELETE.

| Método/rota | Corpo |
| --- | --- |
| `POST /api/agenda/appointments` | Agendamento completo abaixo |
| `PATCH /api/agenda/appointments/[id]` | Mesmo conteúdo sem `origin`, versão atual e `reason` obrigatório |
| `POST /api/agenda/appointments/[id]/confirm` | `{ "expectedVersion": 0 }` |
| `POST /api/agenda/appointments/[id]/start` | `{ "expectedVersion": 1 }` |
| `POST /api/agenda/appointments/[id]/cancel` | Versão e `reason` |
| `POST /api/agenda/appointments/[id]/no-show` | Versão e `reason` |
| `POST /api/agenda/appointments/[id]/checkout` | Versão e `extras` opcionais nos formatos reais de itens do Checkout |
| `POST /api/agenda/blocks` | Profissional, data/hora inicial/final, enum de motivo, razão e versão zero |
| `POST /api/agenda/blocks/[id]/release` | Versão e `reason` |

Exemplo sintético de criação (IDs devem vir do bootstrap do tenant):

```json
{
  "professionalId": "profissional-do-tenant",
  "date": "2026-11-02",
  "time": "10:00",
  "customer": { "kind": "WALK_IN", "name": "Nome informado" },
  "items": [{ "kind": "SERVICE", "catalogId": "servico-do-tenant", "quantity": 1 }],
  "origin": "ADMIN",
  "expectedVersion": 0
}
```

Cliente registrado: `{ "kind": "REGISTERED", "id": "vinculo-local" }`.
Walk-in exige nome; `phone` e `email` são opcionais e compõem o campo dedicado
de snapshot textual de contato, limitado a 100 caracteres conforme o CHECK
existente. Nunca se cria CustomerAccount automaticamente.
Somente `SERVICE` e `PACKAGE`; preços, nomes, durações, ordens e composição vêm do
servidor. Todos os componentes usam o profissional único do Appointment.

Ajuste opcional: `adjustment: { minutes, reason }`, somente proprietário.
`adjustment: null` remove um ajuste em edição pelo proprietário. Assistente não
reescreve um atendimento já ajustado. A edição substitui snapshots por novos
registros, retira logicamente os antigos e cria nova reserva após liberação
lógica da anterior. Nenhum snapshot financeiro histórico é apagado.

BLOCK usa `date/time/offsetMinutes` e `endDate/endTime/endOffsetMinutes`;
`blockReason` aceita `LUNCH`, `ABSENCE`, `PERSONAL`, `MAINTENANCE`, `MANUAL`, `OTHER`.
O enum de motivo é obrigatório; `reason` é a observação opcional. Sem observação,
o texto persistido/auditado é o próprio enum informado, preservando o CHECK de
motivo obrigatório no banco. Liberação exige `reason`. Duração máxima de 31 dias.
Bloqueios não dependem de
jornada publicada para permitir registrar ausência mesmo fora dela, mas nunca
podem sobrepor outra ocupação ativa.

## Datas, disponibilidade e estados

Datas/horas administrativas são interpretadas no timezone IANA da barbearia.
Horário inexistente por DST é rejeitado; horário ambíguo exige `offsetMinutes`
correto. Persistência em UTC/timestamptz. Consultas por data civil abrangem as
transições de DST; validação da ocupação verifica os minutos UTC efetivamente
percorridos, inclusive horas locais repetidas.

Intervalos `[startsAt, endsAt)`; adjacência é permitida. Não se inventa jornada
quando falta calendário publicado. Disponibilidade intersecta SHOP e perfil
profissional, preserva almoço, vigência e exceções `CLOSED`/`REPLACE_WINDOWS`.
Calendário com snapshot de fuso diferente do fuso atual gera conflito explícito.
Edição após mudança do fuso exige cancelar/recriar preservando o snapshot antigo.

Transições: SCHEDULED → CONFIRMED; SCHEDULED/CONFIRMED → IN_PROGRESS,
CANCELED ou NO_SHOW; IN_PROGRESS → CANCELED pela coordenação abaixo ou COMPLETED
exclusivamente pela finalização financeira. Falta não antecede a reserva atual.
Estados finais não são reativados. Nenhuma edição operacional baixa estoque,
recebe pagamento, gera comissão ou movimenta caixa.

## Checkout e atomicidade

O endpoint de comanda exige IN_PROGRESS e versão atual. Cria Sale PENDING com
`origin=AGENDA`, `appointmentId` e `SaleItem.appointmentItemId`. Copia os snapshots
reservados, inclusive composição e duração, sem consultar preços atuais para
reprecificá-los. Pode incluir extras reais do Checkout. Há no máximo uma venda
ativa PENDING/PAID por Appointment, também protegida por índice parcial.

Comanda existente é recuperada; uma nova intenção não acrescenta extras
silenciosamente a uma comanda já criada. PENDING descartada permite nova comanda
com nova chave explícita; replay da chave anterior retorna a resposta anterior.

A edição real da PENDING do Checkout preserva os itens reservados e seus
vínculos; produtos/extras, desconto autorizado e gorjeta continuam editáveis.
Retirada ou alteração de quantidade/profissional dos itens reservados após o
início é rejeitada. O cálculo financeiro usa a mesma função de rateio do Checkout,
sem duplicar regras de desconto/comissão. Gorjeta permanece fora da base.

A finalização real do Checkout, já dentro da transação Serializable, conclui o
Appointment após PAID e antes do commit. Revalida cliente e cobertura de todos os
itens ativos; mantém extras. Falha de conclusão/auditoria provoca rollback da
venda, pagamento, caixa, estoque e comissão. AGENDA antiga sem vínculo continua
compatível. Cancelamento financeiro posterior mantém o atendimento COMPLETED.

Cancelamento operacional SCHEDULED/CONFIRMED libera a ocupação. IN_PROGRESS sem
venda ativa cancela/libera; com PENDING usa o serviço real `voidSale` com o mesmo
TransactionClient e depois cancela/libera. Não há transação aninhada. Se PAID ou
conclusão concorrente vencer, retorna 409, sem estorno financeiro automático.

## Concorrência, auditoria e idempotência

Mutações novas usam Serializable, locks por tenant, versão esperada após lock e
auditoria before/after de cada Appointment/item/componente/ocupação alterado.
Eventos `agenda.*` recebem o marcador da transação pelo banco. Idempotência usa
CheckoutIdempotency com operação namespaced, tenant, ator, hash canônico de
payload/identidade/papel, status e DTO da entidade resultante. `saleId` fica null
para operações da Agenda; não se usa FK fictícia ou metadata como armazenamento
de entidades. Replay revalida a identidade e o escopo próprio do barbeiro.

Somente `40001` e `40P01` recebem retry da transação inteira: três tentativas
totais, backoff de 50/100 ms, mesma intenção/chave. `23P01` é conflito funcional
409, sem retry. Corrida de unicidade da chave pode ler a resposta vencedora sem
reexecutar o negócio. TransactionClient injetado não recebe retry interno: o
coordenador externo é responsável por isolamento, commit, rollback e retry.

Finalização identificada como AGENDA também pode repetir a transação financeira
inteira para esses estados. O comportamento WALK_IN anterior permanece. Falha
antes de identificar a origem mantém o contrato anterior de conflito/repetição
explícita pela mesma chave. Nenhuma trigger implementa retry.

Respostas seguras: 400 validação; 401 ausência de sessão; 403 autorização;
404 entidade não encontrada no escopo; 409 estado/versão/horário incompatível;
500 genérico para desconhecidos. SQL, constraint, tabela, coluna, query e stack
nunca são enviados ao cliente. Códigos transitórios/de integridade do Prisma são
classificados de forma restrita, reutilizando o envelope conhecido já testado.

## Validação e limites desta entrega

Testes locais cobrem serviços, handlers, permissões, DTOs, calendário/DST,
snapshots, versões, idempotência, retry, coordenação e falhas intermediárias.
`tests/integration/agenda-barber-postgres.test.ts` é opt-in e desativado por padrão;
aceita somente PostgreSQL local descartável já migrado, com URL explícita e
confirmação separada. Cada cenário termina em rollback. Não aplica DDL/migrations.

A migration nova e a Subfase B ainda precisam de validação PostgreSQL real
separada; testes de mocks não substituem comprovação de locks/rollback no banco.
Nenhum banco foi acessado para esta implementação. A migration não foi aplicada.

Interface, notificações WhatsApp/e-mail/push, agenda pública/mobile, lista de
espera, recorrência, múltiplos profissionais por Appointment, cashback, configuração
visual/publicação de jornada e novos relatórios financeiros ficam para fases
posteriores. Nenhuma dependência nova é necessária.
