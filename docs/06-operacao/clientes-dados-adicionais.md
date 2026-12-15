# Dados adicionais do cliente administrativo

Ampliação local, sem aplicação ou conexão PostgreSQL nesta etapa. Reutiliza nome,
telefone, e-mail, nascimento civil, observações, status e timestamps do vínculo
`BarbershopCustomer`. Não cria conta de acesso nem vincula contas por coincidência
de CPF, e-mail ou telefone. Walk-in permanece somente um snapshot do atendimento.

## Migration incremental

`20261125120000_customer_administrative_details` preserva as 21 anteriores:

- Cinco colunas: contador inteiro em `Barbershop`; número do código, CPF opcional,
  profissional preferido opcional e consentimento booleano em `BarbershopCustomer`.
- Nenhuma tabela ou enum. Uma FK composta `(barbershopId, preferredProfessionalId)`
  para `Professional`, com RESTRICT; uma relação inversa no Prisma.
- Três índices: código único por tenant, CPF por tenant e preferência por tenant.
  CPF não recebe unicidade nova: o contrato exige telefone único, não CPF único.
- Três CHECKs: número positivo, contador não negativo e CPF válido ou nulo.
- Duas funções novas (CPF e contador), um trigger novo e substituição do guard de
  perfil existente, preservando assinatura e trigger, sem intervalo desprotegido.
- Clientes legados recebem códigos ordenados por `createdAt`, depois ID, dentro
  de cada tenant. E-mails existentes são normalizados sem mudar seu significado.
  Datas, status, vínculos e snapshots permanecem. Nenhum CPF ou consentimento é
  inventado. Nascimento futuro preexistente interrompe a migration para revisão.

## Sequência e concorrência

O formulário nunca fornece o número. O BEFORE INSERT atualiza atomicamente o
contador da própria barbearia e usa RETURNING para atribuir o número. O UPDATE
obtém o lock da linha do tenant. A unicidade composta impede duplicação, o contador
não pode diminuir, e número/tenant/identidade/data são imutáveis. DELETE continua
proibido; bloquear/reativar não libera códigos. Um rollback pode reutilizar um
número ainda não confirmado: esse código nunca foi emitido ao operador.

O formato é `CLI-000001`, com pelo menos seis dígitos, sem truncar valores maiores.
Criação repete a transação inteira no máximo três vezes para 40001/40P01 ou P2034,
mantendo intenção e chave. Não repete duplicidade de telefone nem uma transação
externa já abortada. Se persistir a disputa, retorna o conflito seguro existente.
Os testes locais de concorrência são simulados; a execução real do novo SQL e sua
concorrência PostgreSQL ainda exigem uma validação isolada autorizada.

## Segurança dos dados e leitura

CPF tem checksum validado no servidor e banco, é armazenado somente com números
e sai apenas como `cpfMasked`. Auditoria e resposta idempotente usam o DTO mascarado,
nunca o CPF bruto. O requestHash usa o mecanismo existente, sem persistir o payload.
Não há diagnóstico/log de payload, CPF ou parâmetros. Erros públicos são genéricos
ou funcionais, sem repetir valores. A interface pesquisa via
`POST /api/customers/search`, com corpo JSON, para não colocar documentos na URL.
Consultas diretas por CPF também devem usar esse contrato, não query strings.

A busca administrativa cobre nome, telefone normalizado, e-mail case-insensitive,
CPF exato normalizado e código exato. Continua paginada e limitada ao tenant e aos
papéis administrativos já permitidos. Agenda e Checkout conservam seus DTOs mínimos
e não recebem CPF. Preferências novas exigem profissional BARBER ativo do tenant.
Uma preferência histórica cujo profissional foi inativado pode ser mantida em
edições de outros campos; não é oferecida como nova atribuição.

O e-mail é opcional, trim/lowercase; limpar o e-mail local não restaura o e-mail de
uma conta global legada. Nascimento é DATE, comparado à data civil de hoje no fuso
operacional do tenant. Não existe offset manual. Consentimento começa false e só
fica true por escolha explícita, com antes/depois e operador na auditoria existente.

## Interface e edição

Nome e telefone são os únicos campos a preencher obrigatoriamente. Status inicia
Ativo e continua usando ACTIVE/BLOCKED. O grupo recolhível “Informações adicionais”
contém e-mail, CPF, nascimento, preferência, observações e autorização de marketing.
CPF salvo não é baixado para edição: campo não alterado preserva o documento;
“Remover CPF salvo” envia remoção explícita. Código, criação e atualização não são
inputs. Código, CPF mascarado e início do relacionamento aparecem na leitura.

PATCH mantém expectedUpdatedAt, lock, Serializable, auditoria e idempotência. Não
aceita código, contador, timestamps, papel, tenant ou vínculo de conta no payload.

## Arquivos desta ampliação

- `prisma/schema.prisma`
- `prisma/migrations/20261125120000_customer_administrative_details/migration.sql`
- `src/lib/customers/details.ts`
- `src/lib/customers/search.ts`
- `src/lib/customers/retry.ts`
- `src/lib/customers/services.ts`
- `src/lib/customers/validation.ts`
- `src/app/api/customers/search/route.ts`
- `src/features/customers/form.ts`
- `src/features/customers/components/customer-additional-fields.tsx`
- `src/features/customers/components/customer-view.tsx`
- `tests/fixtures/customer-migrations-before-details.json`
- `tests/unit/customer-details.test.ts`
- `tests/unit/customer-details-schema.test.ts`
- `tests/unit/customer-details-ui.test.ts`
- `tests/unit/customer-services.test.ts`
- `tests/unit/customer-agenda.test.ts`
- `tests/routes/customers.test.ts`
- `tests/unit/agenda-barber-migration.test.ts`
- `tests/unit/owner-professional-link-schema.test.ts`
- `docs/06-operacao/clientes-dados-adicionais.md`

## Validação local

30 testes adicionados. Suíte completa: 2.234 aprovados e 62 opt-in ignorados.
Prisma format/validate/generate, TypeScript, lint dos arquivos envolvidos, build
webpack e diff check passaram. Os 21 arquivos de migrations anteriores mantiveram
seus hashes brutos nesta entrega; a regressão permanente também registra hashes
normalizados para não confundir core.autocrlf com alteração do SQL.

Sem acesso ao banco, aplicação de migration, alteração de dependências ou .env,
commit, push ou reinício do servidor. O teste visual com os novos campos exige
primeiro validar/aplicar esta migration em ambiente descartável autorizado.
