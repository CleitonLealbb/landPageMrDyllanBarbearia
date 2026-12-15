# Auditoria de fingerprints — 09/12/2026

## Causa comprovada do bootstrap

A divergência veio exclusivamente da **ordenação das chaves do JSON**. Os dois hashes foram reproduzidos sobre o mesmo array de uma linha lida do PostgreSQL em transação explicitamente READ ONLY:

| Algoritmo | SHA-256 UTF-8 hexadecimal |
| --- | --- |
| Histórico v1, ordem de inserção das propriedades | `2ed857859a12944c6efda44990e2cc7cff19b6e07740a47e21105980963901c1` |
| Canônico v2, propriedades ordenadas | `522ac415defb433e5b92a16e795e98fd7a50128acf6d078b9b8729995ff4fa17` |

O primeiro coincide exatamente com o inventário histórico; o segundo, com o preflight bloqueado. Nenhum fingerprint esperado foi substituído. A coincidência do digest v1 do registro completo confirma equivalência com a evidência histórica, dentro da garantia criptográfica do SHA-256. Não foi encontrada alteração real no bootstrap.

## Fontes recuperadas e seleção

O comando histórico foi localizado no registro local de execução do Codex, ordinal **23202**. O comando do preflight novo foi localizado no mesmo registro, ordinal **23792**; era `.tmp-cashback-scenario8-corrected.mjs`, já removido. O JSON desta auditoria registra os hashes das duas entradas de comando para rastreabilidade, sem copiar dados privados do registro de sessão.

Histórico:

```js
createHash('sha256')
  .update(JSON.stringify(value, (_, x) => typeof x === 'bigint' ? String(x) : x))
  .digest('hex')
```

Novo: primeiro aplica a mesma fronteira JSON, depois ordena recursivamente as chaves e aplica SHA-256. Ambos usam UTF-8 e hexadecimal.

A consulta histórica selecionava **todos os campos persistidos** de `Barbershop`, filtrava o prefixo do ID do bootstrap e ordenava por `id`. A nova selecionava os mesmos campos e filtrava o prefixo em memória. Havia exatamente um bootstrap. Não houve inclusão, omissão ou alteração de valor de campo nem diferença na ordem dos registros.

Ordem histórica dos campos:

`id, name, phone, email, address, status, createdAt, slug, timezone, customerCodeSequence`

Ordem canônica:

`address, createdAt, customerCodeSequence, email, id, name, phone, slug, status, timezone`

### Tipos e serialização

| Tipo | Tratamento dos dois algoritmos |
| --- | --- |
| Date | `toJSON()` produz o mesmo instante ISO em UTC, com milissegundos; sem offset manual ou fuso do navegador. |
| Decimal | `toJSON()` produz texto decimal, preservando precisão; não há conversão por Number. Não ocorre no bootstrap observado. |
| BigInt | Texto decimal pelo replacer; não há conversão por Number. Não ocorre no bootstrap observado. |
| null | Mantido explicitamente. |
| undefined | Omitido em objeto e convertido em null em posição de array, conforme JSON.stringify. Não aparece como valor de coluna SQL do bootstrap. |
| Enum/texto | Texto preservado. |
| JSON | Valores e ordem de arrays preservados; somente a ordem das propriedades de objetos muda no v2. |

As representações sanitizadas antes/depois, sem nomes, contatos ou valores privados, estão no inventário JSON.

## Histórico de migrations

O histórico completo relido também reproduziu o digest v1 arquivado:

- Histórico v1: `09f9750ee021724833fd3e5ebe78108f1678334455b192e6ba38c2439fb5c7d8`.
- Canônico v2 sobre o mesmo histórico: `2b45034d2408e7d85789c3847e8d3410ac2ecad965ece6f19963e91cb9b0b5ec`.

Isso confirma que comparar diretamente o digest v2 com a baseline v1 também provocaria um falso bloqueio nessa verificação. O histórico não foi editado.

## As 64 fixtures históricas

Somente após reproduzir e esclarecer o bootstrap, foram lidos os registros do tenant histórico autorizado. Contagens globais, contagens por tabela e IDs sanitizados coincidiram com o inventário salvo. Nenhum novo tenant foi criado.

| Tabela | Registros | Evidência histórica comparada |
| --- | ---: | --- |
| Barbershop | 1 | Contagem e ID sanitizado do tenant do cenário |
| User | 1 | Contagem e ID sanitizado |
| BarbershopUser | 1 | Contagem e ID sanitizado |
| Professional | 1 | Contagem e ID sanitizado |
| Service | 1 | Contagem e ID sanitizado |
| ProfessionalService | 1 | Contagem e chave composta sanitizada |
| BarbershopCustomer | 1 | Contagem e ID sanitizado |
| CashRegister | 1 | Contagem e ID sanitizado |
| CashSession | 1 | Além do ID: saldo de abertura e status documentados junto do OPENING |
| CashMovement | 1 | Campos documentados do OPENING zero, inclusive ausência de vínculo com venda/pagamento |
| CashbackPolicyRevision | 1 | Contagem e ID sanitizado |
| CashbackAccount | 1 | ID, cliente e projeção |
| CashbackLot | 2 | Campos documentados de origem, valor, criação, validade e saldo residual |
| CashbackEntry | 4 | Campos documentados de conta, lote, venda, espécie e valor |
| CashbackSale | 2 | Campos documentados de vínculos, consumo, geração, concessão e recuperação |
| Sale | 3 | Campos documentados de estado, versão, valor, cliente, caixa e finalização |
| SaleItem | 3 | Contagem e ID sanitizado |
| SaleServiceComponent | 3 | Contagem e ID sanitizado |
| CommissionEntry | 2 | Base, valor e espécie documentados |
| CheckoutActor | 11 | Contagem e ID sanitizado |
| CheckoutAuditEvent | 11 | Campos documentados de ator, ação, entidade e sufixo da chave |
| CheckoutIdempotency | 11 | Campos documentados e hashes integrais das 11 respostas persistidas |
| **Total** | **64** | **Sem divergência nos campos históricos disponíveis** |

Foram comparadas projeções documentadas de **37 registros**, mais dois campos de **uma sessão de caixa** referenciada pelo OPENING: **38 registros com algum conteúdo persistido comparável**. Os outros 26 têm somente contagem/identidade sanitizada arquivada. Os 11 hashes de payload idempotente coincidiram exatamente pelo algoritmo histórico.

### Limitação da classificação integral

O inventário anterior **não contém snapshots ou hashes completos por registro ou por tabela** das 64 fixtures. Guardava contagens, IDs abreviados e algumas projeções financeiras. Portanto:

- bootstrap: diferença apenas de canonicalização, comprovada pelo hash completo histórico;
- fixtures: **64 inconclusivas quanto à equivalência integral de todos os campos**;
- diferenças reais encontradas nos campos comparáveis: **zero**;
- não se deve afirmar que todos os campos históricos dos 64 registros foram comprovadamente preservados.

O JSON lista cada um dos 64 registros com ID sanitizado, classificação, campos verificados, campos sem evidência histórica e os dois hashes calculados sobre sua versão atual. Esses hashes atuais não são rotulados como hashes arquivados no passado. Nenhum digest completo histórico foi inventado.

## Canonicalizador proposto e próximo preflight

Foi preparado, somente no escopo de testes, `tests/integration/cashback-evidence-fingerprint.ts`:

1. v1 explícito para reproduzir a evidência arquivada, preservando a ordem de propriedades do resultado do driver;
2. v2 único e determinístico para novas evidências: fronteira JSON, BigInt decimal, chaves ordenadas por comparação independente de locale, arrays preservados;
3. coleções de registros ordenadas por chave primária declarada, com rejeição de chaves ausentes ou duplicadas;
4. comparação de compatibilidade exige o digest v1 esperado; não aceita genericamente qualquer variante nem substitui a baseline.

Recomendação: o próximo preflight deve comparar os hashes históricos do bootstrap e do histórico de migrations usando **v1**, e registrar os hashes **v2** em campos separados com identificação do algoritmo. A comparação direta entre v2 e o valor histórico v1 deve ser removida apenas em uma preparação explicitamente revisada. O guard financeiro existente não foi alterado por esta auditoria.

Para as fixtures, os fingerprints completos agora observados podem servir como evidência datada para uma comparação antes/depois futura, mediante aceitação explícita dessa limitação. Não certificam retroativamente os campos que nunca foram arquivados. O inventário antigo permanece intacto.

## Validações e restrições

- 56 testes locais de canonicalização e guards aprovados, em três arquivos.
- TypeScript e lint do novo escopo aprovados.
- Regressões: Date, Decimal, BigInt, null/undefined, enum, JSON, ordem de campos, arrays, chaves simples/compostas, UTF-8 e comparação estrita do digest legado.
- O auditor encontrou uma falha própria `P2010 / 42703` ao assumir a chave de ordenação de uma tabela vazia; a leitura foi corrigida para obter as chaves primárias do catálogo. A primeira exceção está registrada como nota da auditoria. Nenhuma diferença de dados foi inferida desse erro.
- Todas as transações no banco foram explicitamente READ ONLY. Não foram executados locks de linha, funções financeiras, cenário 8, criação de tenant, DML, DDL, deploy, resolve, db push, seed, reparo ou limpeza.
- Nenhuma alteração em produção, schema, migrations, dependências ou `.env`. Sem servidor, commit ou push.

Inventário e fingerprints: [auditoria sanitizada](cashback-fase2-fingerprint-auditoria.json).

## Aceitação prospectiva e execução posterior

Em 09/12/2026, o proprietário aceitou explicitamente os fingerprints completos v2 observados nesta auditoria como baseline prospectiva. Essa aceitação não altera os hashes históricos v1 nem certifica retroativamente os campos não arquivados. A execução corrigida posterior do cenário 8 teve PASS; os 64 registros permaneceram iguais por comparação v2 integral antes/depois. Ver [resultado e inventário da execução](cashback-fase2-cenario8-v2-resultado.md). O JSON original desta auditoria foi preservado byte a byte.
