# Agenda operacional — Subfase B

Serviços administrativos em `src/lib/agenda`, com Prisma injetável via
`createAgendaServices(client)`. Somente a fachada `production.ts` importa o
singleton. Os handlers usam a fachada e os parâmetros assíncronos do Next 16.
A interface operacional da Subfase C usa esses contratos em `/dashboard?view=agenda`.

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

Notificações WhatsApp/e-mail/push, agenda pública/mobile, lista de
espera, recorrência, múltiplos profissionais por Appointment, cashback, configuração
visual/publicação de jornada e novos relatórios financeiros ficam para fases
posteriores. Nenhuma dependência nova é necessária.

## Subfase C — preview e interface operacional

`POST /api/agenda/appointments/preview` é uma consulta autenticada, sem
`Idempotency-Key`, sem reserva e sem escritas em qualquer tabela. Tenant e
identidade vêm exclusivamente da sessão. O corpo tem limite de 64 KiB.

Os modos explícitos são `CREATE` e `EDIT`. Ambos recebem `professionalId`,
`date`, `time`, `offsetMinutes` opcional, `customer` e `items` nos formatos da
criação. `EDIT` também exige `appointmentId` e `expectedVersion`. Não aceita
preços, duração manual, identidade, tenant, notas ou motivo de mutação.

A consulta reutiliza autorização, snapshots, composição, cálculo inteiro de
centavos, duração, timezone/DST e disponibilidade da operação definitiva.
Na edição, revalida estado, versão, fuso e permissão, exige reserva ativa e
exclui somente as ocupações ativas do próprio atendimento da busca de conflito.
Assistente não revisa atendimento com duração ajustada. Barbeiro não edita.

O DTO inclui modo, vínculo/versão na edição, profissional, timezone, início/fim
ISO, duração calculada, subtotal/total em centavos, itens e componentes com
preços e durações, e `available: true`. Não expõe contato, auditoria ou dados
internos. Disponibilidade é consultiva: criação/edição continuam recalculando e
revalidando tudo na transação. Um conflito posterior ao preview retorna 409.

A interface usa os tokens e componentes existentes. Dia tem grade de 15 minutos,
cabeçalho/horários fixos e linha do instante atual; Semana apresenta sete dias
consecutivos com acesso à grade diária; Lista funciona também no celular.
Horários inexistentes por DST não são inventados; horas repetidas têm instantes
e offsets distintos. Sem calendário publicado não se oferece disponibilidade.

Criação e edição exigem “Resumo da seleção” obtido no servidor antes de salvar,
com aviso explícito de revalidação. Alterar a seleção invalida o preview.
Não há cliente anônimo sem nome: o contrato WALK_IN exige identificação textual.
Buscas de clientes usam o bootstrap real, mínimo de três caracteres e até 20
resultados. A agenda carrega todas as páginas dos dias exibidos.

Confirmação, início, cancelamento, falta, bloqueio/liberação e envio ao Checkout
usam versão e chaves reais. Resposta incerta bloqueia a edição até repetir a
mesma intenção/chave. Não há conclusão otimista, cancelamento financeiro pela
Agenda nem reserva feita pelo preview. A venda vinculada é recuperada pelo GET
existente no Checkout, via `/dashboard?view=checkout&saleId=...`.

Validação local inclui preview, controllers, renderização, contratos de rotas e
regressões da Agenda/Checkout. Verificação visual autenticada e validação real
no PostgreSQL desta interface permanecem separadas. Nenhum banco externo é
necessário para executar a suíte local; nenhum teste local aplica migrations.

## Subfase C.1 — configuração e publicação

Nova migration incremental `20261103120000_agenda_calendar_publication`.
Não modifica as 17 migrations anteriores nem adiciona tabelas/campos ao schema.
Rascunhos são agregados completos e imutáveis, auditados na criação. Editar é
`POST` de uma nova revisão completa, com `sourceCalendarId`; não há PATCH/DELETE.
A origem é tenant-safe e conferida também pelo guard de auditoria do banco.

Somente BARBERSHOP_OWNER acessa:

- `GET /api/agenda/calendars?page=1&pageSize=20`
- `POST /api/agenda/calendars`
- `GET /api/agenda/calendars/[id]`
- `POST /api/agenda/calendars/[id]/publish`

Criação exige `scope` SHOP/PROFESSIONAL, profissional apenas no segundo caso,
`date`, `time`, `offsetMinutes` opcional, `reason`, `week` com os sete dias
explícitos (0=domingo) e `exceptions`. Dia fechado tem `windows: []`.
Cada janela usa `startMinute`/`endMinute`; fim 1440 é permitido. Janelas semanais
admitem `validFrom`/`validUntil` civis; ausência de validFrom usa a data de início.
Cada exceção tem `date`, `reason`, kind CLOSED (sem janelas) ou REPLACE_WINDOWS
(substitui o dia, com janelas). Limites: 12 janelas/dia e 100 exceções, 64 KiB.
Sobreposição e intervalos inválidos são recusados na validação e pelo banco.

Publicação exige `expectedRevision` da última publicação do escopo (zero se
nenhuma), motivo e `acknowledgeImpact`. Transação Serializable, advisory lock
por tenant/escopo/profissional, retry limitado já existente e idempotência.
O banco exige expectedRevision na auditoria antes da alteração. Publicação e
supersessão têm auditorias próprias de antes/depois, composição integral e
autor proprietário revalidado; autor não é inferido do criador histórico.

Só é permitido encerrar uma publicação ainda aberta, uma única vez. A vigência
da sucessora deve avançar a última publicação e, na substituição, não pode ser
retroativa. Publicações já delimitadas não são reprogramadas. Uma vigência
futura pode ser publicada antecipadamente; não fica disponível antes do início.
O banco exige o sucessor exato na mesma transação para aceitar o encerramento.
Não existe backfill, reabertura de publicação ou atualização genérica histórica.

A composição é selada quando seu evento de auditoria é inserido: não se pode
anexar filhos depois, inclusive após SET CONSTRAINTS IMMEDIATE. Filhos só podem
ser inseridos durante a criação do agregado na transação raiz. Guards de UPDATE
e DELETE dos filhos e de DELETE do calendário continuam intactos.

Sem calendário profissional aplica-se o geral; quando há ambos, usa-se a
interseção. Um calendário profissional não amplia um dia geral fechado.
O bootstrap inclui segmentos de vigência do dia para não antecipar horários de
uma publicação que começa no meio do dia. A UI desabilita períodos indisponíveis,
confere a duração inteira e conserva mensagens seguras do servidor. O backend
continua sendo a autoridade final para preview e gravação.

Configuração visual: `/dashboard/configuracoes/horarios-agenda`. Editor semanal,
cópia entre dias, dias fechados, exceções, resumo e confirmação de publicação.
Avisos conferem até 200 atendimentos futuros; acima disso a conferência é
explicitamente parcial. O proprietário precisa confirmar o alerta. Nenhum
atendimento, snapshot, ocupação ou vínculo financeiro existente é alterado.

Validação PostgreSQL posterior (não executada na implementação):
`tests/integration/agenda-calendars-postgres.test.ts` é opt-in, exige migration
C.1 previamente aplicada sob autorização separada e checksum exato. Usa somente
AGENDA_C1_POSTGRES_URL explícita no host descartável autorizado, jamais fallback
DATABASE_URL ou singleton. Não executa migrations ou DDL. Cenários comuns
terminam em ROLLBACK; a disputa entre dois clientes retém apenas o tenant com
prefixo AGENDA_C1_RUNTIME_TEST, inventariado ao final e descartado com a branch.
Interface autenticada e PostgreSQL real ainda precisam dessa validação separada.
