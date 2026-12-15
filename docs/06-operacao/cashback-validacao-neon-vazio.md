# Cashback Fase 2 — validação futura em Neon vazio

> ROTEIRO HISTÓRICO: preparação inicial de um banco vazio com 25 migrations. O estado atual tem 27 migrations ativas e 27/27 checksums corretos; cenários 1–7 PASS. O cenário 8 ampliado foi autorizado e executado uma vez, terminou em FAIL e reteve 64 registros exclusivos: [resultado e inventário](cashback-fase2-cenario8-resultado.md). O banco não está mais sem fixtures. Os comandos e o helper abaixo fixam 25 migrations e não devem ser reutilizados nesse banco sem revisão e nova autorização. Nenhuma migration foi reaplicada nessa execução.

> ATUALIZAÇÃO 09/12/2026: o cenário 8 corrigido passou em uma única execução posterior autorizada e reteve 81 novas fixtures, preservando as 64 antigas por comparação integral prospectiva v2. Estado atual: bootstrap + 145 fixtures, 27/27 checksums corretos. A autorização desta execução foi consumida. Ver [resultado atual](cashback-fase2-cenario8-v2-resultado.md). As instruções históricas abaixo não autorizam novas execuções ou limpezas.


Preparação somente. Nenhum banco criado ou conectado, migration aplicada ou teste PostgreSQL executado por este procedimento nesta entrega. Aplicação e execução dos sete cenários dependem de nova autorização específica para o novo host. O oitavo cenário concorrente e qualquer retenção continuam sem autorização.

## Banco necessário

Criar externamente um banco Neon novo, vazio e descartável, exclusivo para esta entrega. Uma branch clonada do banco atual não atende ao requisito. Exigir:

- destino validado pelo par host + banco; o mesmo endpoint pode hospedar o banco novo, mas o par `ep-crimson-lake-acey2nro.sa-east-1.aws.neon.tech/neondb` continua explicitamente proibido;
- ausência de `_prisma_migrations`, inclusive vazia;
- ausência de tabelas da aplicação, views, sequências, enums/domínios e funções próprias preexistentes;
- schema alvo `public` existente e vazio;
- banco dedicado, não `postgres`, `template0` ou `template1`;
- DATABASE_URL fornecida exclusivamente no ambiente do PowerShell local; nunca no chat, arquivos versionados ou parâmetros da linha de comando.

O script `scripts/cashback-fresh-neon.mjs` não cria nem aplica nada. Seus dois modos fazem somente consultas em transação READ ONLY. O host, o nome do banco e o schema são conferidos antes e depois da conexão. A URL é explícita no Prisma Client e a descoberta de `.env` é desabilitada. Não há import do singleton de produção. O guard também confirma os bytes preservados das 24 migrations anteriores.

O guard não consegue provar que o endpoint pertence a uma branch descartável: essa origem deve ser confirmada no painel Neon antes de autorizar. Ele comprova o destino explicitamente escolhido e os catálogos vazios no instante da consulta. Não compartilhar esse banco com outros operadores; qualquer mudança entre preflight e deploy invalida a autorização operacional e exige nova conferência.

O formato de endpoint aceita os rótulos de roteamento e provedores do Neon, sem fixar região ou host novo no código. Exige correspondência exata com `CASHBACK_FRESH_NEON_EXPECTED_HOST`, banco `cashback_fase2_validation` e confirmação literal `FRESH_DISPOSABLE_NEON`. O mesmo host anterior é permitido exclusivamente nesse banco de validação, após confirmação de `current_database()`, ausência de `_prisma_migrations` e catálogo vazio. O banco `neondb` do endpoint anterior e seu alias pooler, qualquer outro banco (inclusive `postgres`), endereços locais e domínios externos ao Neon continuam proibidos. A saída informa somente `hostConfirmed: true`, sem imprimir o host completo.

As três variáveis não secretas podem ser acrescentadas manualmente ao `.env` local:

```dotenv
CASHBACK_FRESH_NEON_EXPECTED_HOST=<HOST_EXATO_DA_BRANCH_TEMP_CONFIRMADO_LOCALMENTE>
CASHBACK_FRESH_NEON_EXPECTED_DATABASE=cashback_fase2_validation
CASHBACK_FRESH_NEON_CONFIRM=FRESH_DISPOSABLE_NEON
```

O valor esperado do host deve ser conferido pelo proprietário contra o painel Neon; não derivá-lo automaticamente da URL durante a execução, pois isso eliminaria a comparação independente. Não enviar a DATABASE_URL pelo chat. O script continua sem carregar `.env` automaticamente: as variáveis devem estar no ambiente do PowerShell. Para uma futura execução explicitamente autorizada do preflight com as variáveis do arquivo local, pode-se usar `node --env-file=.env scripts/cashback-fresh-neon.mjs check-empty`; essa carga é explícita, sem dotenv. Variáveis já presentes no processo prevalecem e precisam corresponder ao destino esperado, ou o guard recusará.

## 1. Preparar ambiente — sem executar agora

No diretório `C:\projetos\landPageMrDyllanBarbearia`, em PowerShell cujo ambiente já contenha a DATABASE_URL nova:

```powershell
# Substitua apenas metadados não secretos pelos valores aprovados no Neon.
$env:CASHBACK_FRESH_NEON_EXPECTED_HOST = '<NOVO_HOST_EXATO_AUTORIZADO>'
$env:CASHBACK_FRESH_NEON_EXPECTED_DATABASE = 'cashback_fase2_validation'
$env:CASHBACK_FRESH_NEON_CONFIRM = 'FRESH_DISPOSABLE_NEON'
if (-not $env:DATABASE_URL) { throw 'DATABASE_URL temporária ausente' }
if ($env:CASHBACK_CHECKOUT_RETAIN_FIXTURES) { throw 'Retenção não autorizada' }
node scripts/cashback-fresh-neon.mjs check-empty
if ($LASTEXITCODE -ne 0) { throw 'Preflight recusado; não aplicar migrations' }
```

Esta etapa não usa `prisma migrate status` antes do deploy, pois ainda não deve existir histórico. O script mostra somente confirmação do host, banco, schema, contagens e resultado; nunca o host completo, URL, usuário ou senha. O par proibido do banco anterior, localhost, host sem confirmação, banco diferente, parâmetros de conexão alternativos, schema divergente ou qualquer objeto anterior causam recusa antes da aplicação.

## 2. Aplicar todas as 25 migrations — somente após autorização específica

Não executar esta seção com a autorização de preparação. A autorização futura deve nomear o novo host e permitir deploy desde `0_init`, incluindo a criação das estruturas/extensão previstas nas migrations. Nenhuma migration antiga será alterada para este banco.

```powershell
# Exige autorização futura; repetir o guard imediatamente antes da escrita.
node scripts/cashback-fresh-neon.mjs check-empty
if ($LASTEXITCODE -ne 0) { throw 'Banco não vazio ou destino não confirmado' }

# A URL já validada permanece exclusivamente no ambiente; não a imprimir.
$deployOutput = & npx.cmd prisma migrate deploy 2>&1
if ($LASTEXITCODE -ne 0) {
    $codes = [regex]::Matches(($deployOutput -join "`n"), '\bP\d{4}\b').Value | Select-Object -Unique
    Write-Output ('Falha no deploy; códigos Prisma: ' + ($codes -join ', '))
    Remove-Variable deployOutput -ErrorAction SilentlyContinue
    throw 'Interromper sem resolve, reaplicação ou reparo manual'
}
Remove-Variable deployOutput -ErrorAction SilentlyContinue
Write-Output 'Deploy concluído; verificar histórico e checksums.'

$statusOutput = & npx.cmd prisma migrate status 2>&1
$statusExit = $LASTEXITCODE
$statusText = $statusOutput -join "`n"
if ($statusExit -ne 0 -or $statusText -notmatch '25 migrations found' -or $statusText -notmatch 'Database schema is up to date') {
    Remove-Variable statusOutput,statusText -ErrorAction SilentlyContinue
    throw 'Status não confirmado; parar sem executar testes'
}
Remove-Variable statusOutput,statusText -ErrorAction SilentlyContinue
node scripts/cashback-fresh-neon.mjs verify-applied
if ($LASTEXITCODE -ne 0) { throw 'Histórico ou checksums divergentes; não executar testes' }
```

O modo `verify-applied` exige exatamente 25 registros únicos, concluídos, sem reversão ou logs de falha e com SHA-256 igual ao arquivo local para cada migration. Não aceita o drift histórico do banco antigo. Não atualiza `_prisma_migrations`. Saídas brutas dos comandos Prisma são capturadas para evitar exposição de detalhes de conexão. Uma falha exige diagnóstico sanitizado separado, não reparo automático.

## 3. Executar somente sete cenários com rollback — autorização futura

Somente depois de deploy/status/checksums aprovados e autorização dos testes. O comando aponta para um único arquivo; não incluir o arquivo de concorrência.

```powershell
node scripts/cashback-fresh-neon.mjs verify-applied
if ($LASTEXITCODE -ne 0) { throw 'Pré-condições não atendidas' }
if ($env:CASHBACK_CHECKOUT_RETAIN_FIXTURES) { throw 'Cenário concorrente proibido' }
$env:CASHBACK_CHECKOUT_POSTGRES_HOST = $env:CASHBACK_FRESH_NEON_EXPECTED_HOST
$env:CASHBACK_CHECKOUT_POSTGRES_URL = $env:DATABASE_URL
$env:CASHBACK_CHECKOUT_POSTGRES_CONFIRM = 'DISPOSABLE_NEON'
try {
    npx.cmd vitest run tests/integration/benefits-checkout-postgres.test.ts --pool=forks --maxWorkers=1 --no-file-parallelism --no-sequence.concurrent --no-sequence.shuffle --bail=1
    if ($LASTEXITCODE -ne 0) { throw 'Primeira falha: interromper sem correções ou novas execuções' }
} finally {
    Remove-Item Env:CASHBACK_CHECKOUT_POSTGRES_URL -ErrorAction SilentlyContinue
    Remove-Item Env:CASHBACK_CHECKOUT_POSTGRES_HOST -ErrorAction SilentlyContinue
    Remove-Item Env:CASHBACK_CHECKOUT_POSTGRES_CONFIRM -ErrorAction SilentlyContinue
}
```

Ordem: isolamento/rollback SQL; PENDING/VOIDED; concessão parcial/replay/cancelamento; integral/FEFO e empate; dois tenants; recuperação futura; vencimento/restituição. As chamadas não são concorrentes e seguem a ordem declarada no arquivo. Cada cenário faz rollback externo e consulta independente de todas as tabelas inventariadas pelo prefixo exclusivo. Cada relatório `[cashback-checkout-rollback]` deve informar `totalRecords: 0`; falha no inventário também interrompe. Não apagar fixtures contornando guards.

O arquivo `benefits-checkout-concurrency-postgres.test.ts` permanece separado, desativado e fora do comando. Não definir `CASHBACK_CHECKOUT_RETAIN_FIXTURES`, não executar o oitavo cenário e não realizar retenção. Nenhuma política ou concessão real deve ser criada: os registros dos sete cenários são fixtures exclusivas e transacionais.

## Pendências independentes do banco novo

Investigar futuramente a origem exata dos checksums aplicados no banco antigo para:

- `20260806222509_mobile_customer_catalog_foundation`;
- `20260924_add_tv_media`.

A busca nos blobs alcançáveis pelas branches, referências e reflogs locais não encontrou esses dois checksums. Não presumir qual SQL foi aplicado, reconstruir por suposição, restaurar migrations ou editar registros. A validação em banco vazio não resolve essa dívida histórica e não autoriza qualquer mudança no banco atual.

Proibidos: migrate resolve, migrate dev, db push, seed, reparos SQL, edição de histórico, commit e push.
