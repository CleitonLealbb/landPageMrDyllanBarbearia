# Cashback Fase 2 ? cen?rio 8 corrigido: PASS

Data operacional: 09/12/2026. **Uma ?nica execu??o financeira**, um worker, dois PrismaClient independentes por disputa, transa??es Serializable reais. Cen?rios 1?7 n?o foram executados novamente.

Tenant novo completo: `CASHBACK_CHECKOUT_RACE_9e310f8f-f4c8-42b1-b9f3-dad63176f619:tenant`.

Tenant hist?rico preservado: `CASHBACK_CHECKOUT_RACE_91cf19e7-5ec8-4bcc-bcf4-82576f64f2b6:tenant`.

## Resultado dos tr?s fluxos

| Fluxo | Resultado comprovado |
| --- | --- |
| Chaves distintas | PASS: uma resposta confirmada, uma recusada; uma ?nica venda paga na disputa e d?bito de 10.000 centavos |
| Mesma chave e mesma inten??o | PASS: duas respostas estruturalmente equivalentes, vinculadas ? mesma opera??o confirmada; um ?nico settlement/d?bito/comiss?o/auditoria/idempot?ncia |
| Mesma chave e inten??o divergente | PASS: um vencedor; perdedor recebe 409 espec?fico; replay posterior do vencedor preservado e inten??o original n?o substitu?da |

O runner confirmou um teste aprovado, zero falhas e zero ignorados. O observador independente produziu o invent?rio sem depender da resposta do commit. N?o houve nova tentativa do cen?rio.

## Preflight e preserva??o

- Destino descart?vel confirmado pelo guard de host + banco, sem exposi??o de credenciais. Banco: cashback_fase2_validation.
- 27 migrations ativas/conclu?das, nenhuma pendente ou incompleta; 27/27 checksums iguais aos arquivos locais, antes e depois.
- Carregamento do guard com pathToFileURL(caminhoAbsoluto).href; importa??o local verificada como file:.
- Hashes hist?ricos v1 comparados somente com v1. Bootstrap v1 antes/depois: `2ed857859a12944c6efda44990e2cc7cff19b6e07740a47e21105980963901c1`.
- Bootstrap v2 antes/depois: `522ac415defb433e5b92a16e795e98fd7a50128acf6d078b9b8729995ff4fa17`; os dez campos auditados foram conferidos.
- Hist?rico de migrations v1 antes/depois: `09f9750ee021724833fd3e5ebe78108f1678334455b192e6ba38c2439fb5c7d8`.
- As contagens e IDs das 64 fixtures hist?ricas coincidiram. Os fingerprints completos v2 por tabela e por registro coincidiram com a baseline prospectiva explicitamente aceita e permaneceram iguais entre in?cio e fim: **64/64, nenhuma diferen?a**.
- Os campos hist?ricos dispon?veis continuaram correspondentes ? auditoria aceita; as 11 respostas idempotentes hist?ricas tamb?m foram verificadas diretamente pelo hash v1.
- Esta aceita??o prospectiva **n?o certifica retroativamente os campos que n?o foram arquivados no invent?rio antigo**. O v1 antigo e os documentos hist?ricos n?o foram substitu?dos.
- Dados preexistentes fora do novo tenant, incluindo bootstrap e tenant hist?rico, permaneceram iguais pelo observador. Registros inesperados: zero.

## Retry, locks e commit

O trace confirmou tenant ? sess?o de caixa ? venda nas tentativas que alcan?aram os tr?s locks; todas as cria??es de CheckoutActor observadas ocorreram ap?s o lock do tenant. Foram observadas 12 transa??es da coordena??o concorrente, incluindo leituras de replay, com XIDs distintos por tentativa e isolamento serializable.

- Chaves distintas: cliente A usou uma tentativa financeira; B usou duas. Ap?s o aborto transit?rio inicial, B fez tr?s leituras de replay sem vencedor para sua chave; sua nova transa??o financeira terminou com conflito de saldo, sem sucesso nem novas movimenta??es persistidas.
- Mesma chave/inten??o: uma tentativa financeira por cliente. B teve aborto inicial e recuperou a resposta confirmada em uma transa??o nova de replay; as duas respostas foram equivalentes.
- Inten??o divergente: uma tentativa financeira por cliente. B teve aborto inicial; a releitura encontrou a chave confirmada com outra inten??o e retornou o 409 espec?fico, sem retry de erro de dom?nio.
- M?ximo observado: **duas tentativas financeiras**, abaixo do limite implementado de tr?s. Cada um dos seis concorrentes entrou uma ?nica vez na barreira; retries/replays n?o reentraram.
- Os abortos transit?rios observados foram Prisma P2034, classificados como 40001 pelo c?digo. O conector n?o forneceu SQLSTATE PostgreSQL nativo nesses erros. N?o foi observado 40P01 nesta execu??o.
- As rejei??es e abortos ocorreram nas callbacks. N?o houve falha ou resultado desconhecido de COMMIT. Sucessos correspondem a commit reconhecido ou replay de registro confirmado.

## Estado financeiro do novo tenant

- Quatro comandas de 10.000 centavos: tr?s PAID/version 1 e uma PENDING/version 0.
- Tr?s settlements, cada um com uso de 10.000 centavos; gera??o, concess?o autom?tica e recupera??o: zero.
- Tr?s lotes internos de 10.000 centavos, todos com saldo residual zero. Ledger: tr?s GRANT + tr?s REDEMPTION; concess?es e consumo de 30.000 centavos cada. Proje??o final: zero, sem saldo negativo.
- Nenhum Payment financeiro e nenhum recebimento de venda no caixa. Exatamente um OPENING de zero centavos, saleId e paymentId null.
- Tr?s comiss?es EARNED: base de 10.000 e valor de 4.000 centavos cada; totais de base 30.000 e comiss?o 12.000. Cashback preservou a base de comiss?o.
- Quatorze atores, quatorze auditorias e quatorze idempot?ncias. Cada finaliza??o confirmada tem um ?nico registro e resposta persistida vinculada ? venda correta.

## Invent?rio novo por tabela

As colunas antes/depois contam o banco inteiro. A coluna retidos cont?m somente o novo tenant. IDs s?o sanitizados; todos os registros t?m finalidade exclusiva de teste.

| Tabela | Antes | Depois | Retidos novos | IDs/chaves sanitizados | Finalidade |
| --- | ---: | ---: | ---: | --- | --- |
| Barbershop | 2 | 3 | 1 | id=CASHBACK...tenant | Tenant exclusivo desta execu??o |
| BarbershopCustomer | 1 | 2 | 1 | id=b913994a...79982d | Cliente administrativo exclusivo |
| BarbershopUser | 1 | 2 | 1 | id=48184734...cc2ba9 | V?nculo de propriet?rio |
| CashMovement | 1 | 2 | 1 | id=39e80c4d...9292c1 | OPENING zero; sem venda/pagamento |
| CashRegister | 1 | 2 | 1 | id=996b2fee...bdbad3 | Caixa exclusivo |
| CashSession | 1 | 2 | 1 | id=dedaf217...53e4b9 | Sess?o OPEN, abertura zero |
| CashbackAccount | 1 | 2 | 1 | id=5d0195b2...7db5d0 | Conta e proje??o |
| CashbackEntry | 4 | 10 | 6 | id=25a93faf...5a8a51<br>id=37d83004...bd926f<br>id=ae66754b...89d391<br>id=64a97f7c...a41f56<br>id=9a3653ba...a94968<br>id=48b086e4...3240fb | Tr?s GRANT e tr?s REDEMPTION |
| CashbackLot | 2 | 5 | 3 | id=385d9dcc...220700<br>id=5555fc4f...2c389b<br>id=aca92e89...4fffb9 | Tr?s concess?es internas |
| CashbackPolicyRevision | 1 | 2 | 1 | id=0a43e898...6eef68 | Pol?tica exclusiva da fixture |
| CashbackSale | 2 | 5 | 3 | id=36b222f3...c08f32<br>id=e7e635e8...28ecf6<br>id=6cdc2e3c...2e9863 | Tr?s settlements confirmados |
| CheckoutActor | 11 | 25 | 14 | id=9b2fc606...59e55e<br>id=5e752831...1e6bdb<br>id=3b435f28...8f1ae3<br>id=bf2c18e7...987978<br>id=fe6258c7...3f9a25<br>id=a5ab4821...a5b7ab<br>id=1c350855...ac364c<br>id=e85cd01b...db0793<br>id=723f00b9...8626b6<br>id=89bca654...673f5f<br>id=2505bece...1a30da<br>id=6409bd4d...9e054d<br>id=e0e7bcec...228b3d<br>id=6dbeeb77...a3f166 | Atores de opera??es confirmadas |
| CheckoutAuditEvent | 11 | 25 | 14 | id=f6cba02b...1db32a<br>id=8706ef84...b41b9b<br>id=2adb73d7...43d064<br>id=32dd2504...27b31f<br>id=831f2332...f70abf<br>id=1d646918...3f6d60<br>id=0aba62aa...418acb<br>id=0fce6508...035da9<br>id=df6d2bd0...3e10f5<br>id=0faf8c07...a18e1d<br>id=7a3fa99f...cdc8fb<br>id=c0893ca8...e5a0bc<br>id=be15fc38...e11f15<br>id=2a6c692e...d565a4 | Auditoria transacional |
| CheckoutIdempotency | 11 | 25 | 14 | id=50e548cf...1be7d9<br>id=4acd1673...f00e72<br>id=c185abdb...7fb043<br>id=215a802e...c74c95<br>id=097b2052...fb3ff1<br>id=60d96c77...2af100<br>id=9ed6cb39...5a2656<br>id=0d608d44...9a544a<br>id=88e93fab...9927ab<br>id=e5fd5809...587f63<br>id=de64d9e2...4d2ced<br>id=0eb3c240...d8acc5<br>id=29c9e8b0...1054fc<br>id=cc49a4d8...0359e6 | Inten??es e respostas confirmadas |
| CommissionEntry | 2 | 5 | 3 | id=923da73c...4d1309<br>id=31840af6...ddef39<br>id=2e7f84c4...419168 | Tr?s comiss?es EARNED |
| Professional | 1 | 2 | 1 | id=1e221d50...cd7071 | Profissional ACTIVE |
| ProfessionalService | 1 | 2 | 1 | barbershopId=CASHBACK...tenant; professionalId=1e221d50...cd7071; serviceId=9ed69d82...0165d2 | Habilita??o tenant-safe |
| Sale | 3 | 7 | 4 | id=8a8841c0...6bb55d<br>id=66b90f90...aac3dd<br>id=c4d2123b...729249<br>id=96741b7f...ddfdb0 | Tr?s PAID e uma PENDING |
| SaleItem | 3 | 7 | 4 | id=51e18cd0...7c1c38<br>id=d443fdda...620fac<br>id=d674b98d...85d4bd<br>id=085bc88d...f4f3f1 | Snapshots das quatro comandas |
| SaleServiceComponent | 3 | 7 | 4 | id=7181a535...7208ad<br>id=cfcee55f...fc8000<br>id=c88b1d19...2ad63c<br>id=d99e1840...7e1075 | Snapshots dos servi?os |
| Service | 1 | 2 | 1 | id=9ed69d82...0165d2 | Servi?o da fixture |
| User | 1 | 2 | 1 | id=CASHBACK...:owner | Ator fict?cio expl?cito |

Demais tabelas: zero novas linhas, discriminadas no JSON. **Total novo: 81**, exatamente a variante esperada em que o vencedor divergente usou cashback integral. A alternativa de 84 corresponderia ao vencedor com PIX parcial e concess?o de 150 centavos, que n?o venceu nesta execu??o.

Separa??o final: **1 bootstrap + 64 fixtures antigas + 81 fixtures novas + 0 inesperados = 146 registros da aplica??o**. S?o 145 fixtures dos cen?rios, al?m do bootstrap. N?o houve limpeza nem tentativa de DELETE em registros protegidos; todos ser?o descartados com o banco/branch descart?vel.

## Valida??es e limites

Prepara??o local: 29 testes focados aprovados; TypeScript, lint do escopo e git diff --check aprovados. O ajuste do guard de teste passou a comparar v1 explicitamente com v1; nenhuma assertion financeira foi enfraquecida. A aplica??o, schema, 27 migrations, depend?ncias e .env permaneceram intactos. O teste n?o foi alterado durante a execu??o; a compara??o local de hashes tamb?m confirmou isso.

Inspe??o final confirmou zero processos Node de teste/runtime do projeto. Todos os clientes do teste e do observador foram desconectados. Sem servidor iniciado, deploy, resolve, db push, seed, reparo, commit Git ou push.

As execu??es hist?ricas FAIL e preflights bloqueados permanecem documentados. O resultado atual ? um PASS em uma execu??o controlada, sem certificar prontid?o geral de produ??o ou todas as intercala??es poss?veis. Novas execu??es exigem nova autoriza??o; o banco agora cont?m 145 fixtures protegidas.

Invent?rio completo, fingerprints antes/depois por tabela e registro, diagnostics originais e traces: [JSON sanitizado](cashback-fase2-cenario8-v2-inventario.json).
