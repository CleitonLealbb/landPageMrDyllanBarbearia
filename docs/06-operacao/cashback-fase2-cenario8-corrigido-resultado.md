# Cenário 8 corrigido — execução não iniciada

Data operacional: 08/12/2026. Resultado: **INCONCLUSIVO para o cenário; FAIL no preflight**.

O comando não iniciou o cenário PostgreSQL. O diário registra `executionStarted: false`. Nenhum novo tenant, transação financeira, commit de fixture ou registro foi criado. Os três fluxos concorrentes não foram executados.

## Verificações concluídas

- Host confirmado contra a variável autorizada, sem exposição do endereço.
- Banco `cashback_fase2_validation`, schema `public`, transação explicitamente READ ONLY.
- 27 migrations ativas e concluídas, nenhuma pendente ou incompleta; 27/27 checksums ativos iguais aos arquivos locais.
- Contagens globais iguais ao inventário salvo: 65 registros da aplicação, compatíveis com um bootstrap e as 64 fixtures anteriores.
- Ausência de processo Node anterior relacionado ao projeto/teste confirmada por inspeção de processos, sem encerrar qualquer processo.
- Importação do guard validada localmente com `pathToFileURL(caminhoAbsoluto).href`, esquema `file:`, sem iniciar o cenário.
- Preparação do guard histórico: 20 testes locais aprovados, TypeScript, lint do escopo e `git diff --check` aprovados.

## Primeira divergência

O preflight parou na comparação do fingerprint do bootstrap:

| Campo | Resultado |
| --- | --- |
| Etapa | `read_only_preflight` |
| Operação | Comparação de fingerprint do bootstrap |
| Classe | `AssertionError` |
| Esperado no inventário anterior | `2ed857859a12944c6efda44990e2cc7cff19b6e07740a47e21105980963901c1` |
| Obtido pelo observador atual | `522ac415defb433e5b92a16e795e98fd7a50128acf6d078b9b8729995ff4fa17` |
| Operador | `strictEqual` |
| Código Prisma / SQLSTATE | Não aplicáveis |

O observador atual calcula SHA-256 sobre o JSON canônico do array de linhas do bootstrap, com chaves de objetos ordenadas e serialização JSON de Date/BigInt. A equivalência com a forma usada no inventário anterior ainda precisa ser comprovada. **Não concluir somente pelos hashes divergentes que o registro foi alterado.**

A comparação do histórico completo e os fingerprints por tabela dos 64 registros históricos não foram concluídos, pois eram posteriores a essa assertion. Os checksums ativos das 27 migrations foram conferidos antes dela.

## Inventário e restrições

- Bootstrap: um registro observado; imutabilidade em relação ao artefato anterior ainda não confirmada.
- Fixtures históricas: inventário original de 64 preservado em arquivo separado, sem sobrescrita. As contagens globais coincidiram; a identidade e os fingerprints completos ainda não foram conferidos.
- Novas fixtures: **zero**. Novo tenant: **nenhum**.
- Totais 81/84 novos e 145/148 acumulados: apenas previsão; não executados.
- Nenhum deploy, resolve, db push, seed, reparo, limpeza ou alteração de dados ocorreu. Nenhum servidor, commit Git ou push foi iniciado.
- Conferência final: zero processos Node relacionados a teste/comando do projeto; todos os clientes de leitura foram desconectados.

Houve perda de retorno da ferramenta durante o primeiro pedido de preflight; não havia diário ou processo correspondente depois da conferência. Uma conexão no sandbox foi recusada; somente o preflight READ ONLY foi então realizado fora do sandbox. Isso não representa repetição do cenário 8.

Próximo passo, sem executar automaticamente: conferir a canonicalização/fingerprint histórico e, se necessário e autorizado, diagnosticar a divergência por leitura. Não liberar a execução financeira nem substituir silenciosamente o hash esperado.

Inventário sanitizado: [preflight da execução corrigida](cashback-fase2-cenario8-corrigido-inventario.json). O relatório e o inventário da primeira execução permanecem preservados.

## Esclarecimento posterior — 09/12/2026

A [auditoria READ ONLY dos fingerprints](cashback-fase2-fingerprint-auditoria.md) reproduziu exatamente os dois hashes do bootstrap no mesmo objeto: o antigo preservava a ordem dos campos, o novo ordenava as chaves. O bootstrap não apresentou diferença real frente ao hash histórico. O mesmo ocorreu com o hash do histórico de migrations. As contagens e IDs sanitizados das 64 fixtures coincidiram, assim como os campos históricos disponíveis; a equivalência integral das fixtures permanece inconclusiva porque o inventário antigo não arquivou todos os campos/hashes por registro. Esta auditoria não executou o cenário 8 nem substituiu os valores esperados deste relatório histórico.
