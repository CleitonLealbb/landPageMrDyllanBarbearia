# Clientes administrativos e início do relacionamento

O início do relacionamento é `BarbershopCustomer.createdAt`, já existente e
preenchido pelo banco com `now()`. Não é a criação da conta global nem a data do
primeiro ou próximo atendimento. A apresentação usa o fuso operacional do tenant,
incluindo as diferenças em dias civis, meses completos e anos.

## Ampliação estrutural local, ainda não aplicada

Migration `20261124120000_customer_admin_profile`:

- Torna `customerAccountId` opcional, mantendo sua FK e a unicidade existente.
- Adiciona cinco colunas opcionais: `name`, `phone`, `phoneNormalized`, `email`
  e `birthDate` (DATE). Nenhuma tabela, enum ou coluna de relacionamento nova.
- Adiciona uma unicidade por tenant e telefone brasileiro normalizado, inclusive
  para perfis bloqueados; NULL continua permitido para dados legados sem telefone.
- Adiciona um CHECK de perfil administrativo e formato do telefone normalizado.
- Cria duas funções e um trigger de normalização/imutabilidade. Impede DELETE e
  alteração de ID, tenant, vínculo de conta e data original de criação.
- Copia somente nome, telefone e e-mail de contas já explicitamente vinculadas.
  Não altera timestamps nem inventa aniversário, credenciais ou vínculos.
- Faz preflight de duplicidades históricas por tenant antes da cópia/indexação.
  Duplicidades interrompem a migration inteira; não há merge automático.

A aplicação exige autorização e validação PostgreSQL futura. Não foi aplicada
nesta entrega. O banco precisa dessa estrutura antes de usar as novas consultas.
Os testes locais de SQL são estruturais; não substituem execução PostgreSQL.

## Contratos e autorização

`GET /api/customers` aceita `query`, `page` e `pageSize` (máximo 100), retorna
perfis paginados, contagens e timezone. `GET /api/customers/[id]` inclui início do
relacionamento, dados locais e resumo real de vendas pagas/atendimentos.

`POST /api/customers` exige nome e telefone com DDD. E-mail, aniversário e notas
são opcionais. `PATCH /api/customers/[id]` exige `expectedUpdatedAt` e ao menos um
campo editável. As escritas exigem `Idempotency-Key`, usam Serializable e auditoria
antes/depois. Datas de criação, tenant, identidade, papel e vínculo de conta são
rejeitados no payload. O tenant e o operador vêm exclusivamente da sessão, com
revalidação do vínculo atual. Proprietário e assistente com sessão de usuário
podem administrar; barbeiro não recebe dados privados ou nova permissão.

Os estados persistidos continuam sendo os existentes: ACTIVE e BLOCKED. Não existe
exclusão física pela API. Bloquear/reativar preserva histórico e data original.
Telefone duplicado no mesmo tenant resulta em 409; o mesmo telefone em tenants
diferentes não vincula cadastros nem contas.

## Agenda e Checkout

Cadastro explícito no formulário de atendimento utiliza a mesma API e o instante
real de criação do vínculo. A data futura do atendimento não é enviada ao cadastro.
Cliente sem cadastro não cria vínculo ou conta: permanece um snapshot.

Agenda e Checkout leem dados administrativos locais, com compatibilidade de leitura
para contas legadas explicitamente vinculadas. Nenhum fluxo novo cria User,
CustomerAccount, senha ou acesso; coincidência de e-mail/telefone não vincula contas.
Um futuro fluxo de vinculação exige autorização própria e adaptação explícita do
guard, que hoje protege o vínculo contra alteração.
