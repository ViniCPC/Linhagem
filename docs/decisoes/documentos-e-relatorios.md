# Decisões de documentos e relatórios

## Documentos

O arquivo vai no corpo da requisição, sem formulário multipart. A API confere a extensão, os primeiros bytes e o tamanho enquanto recebe, e grava em disco sem manter o conteúdo na memória. PDF, JPEG e PNG de até 10 MB são aceitos.

Cada arquivo recebe uma chave aleatória de 256 bits como nome e fica em `ARQUIVOS_DIR`, uma pasta que o servidor web não publica. O nome original serve para exibição e download. O registro só é confirmado depois que o arquivo está no lugar definitivo. Uma falha pode deixar um arquivo sem registro, mas não um registro sem arquivo.

O mesmo conteúdo entra uma vez em cada ficha ou lote. Assim, repetir um envio sem resposta não cria uma cópia. O reenvio de um arquivo já gravado recebe 409 `DOCUMENTO_REPETIDO`.

O manual deixa o perfil CONSULTA "sem anexos". A API nega a lista e o arquivo com 403, antes de procurar o documento. O nome de um laudo já pode revelar informação. OPERADOR e ADMIN acessam todos os documentos, pois o manual não separa documentos por pessoa.

O download sai como anexo, com `nosniff` e uma política que impede a execução de conteúdo. A verificação reconhece o formato e não procura vírus. O contrato não prevê excluir ou substituir um documento.

## Uma consulta por relatório

Cada relatório tem uma única consulta. A lista paginada, os totais, os cartões do painel e o CSV partem dela, com os mesmos filtros. Uma diferença entre a tela e o arquivo exigiria duas consultas, e só há uma.

Os totais do painel vêm do relatório para onde o cartão aponta. O endereço do cartão traz os filtros usados na conta.

## Definições do painel

| Cartão                | Conta                                                                           | Referência |
| --------------------- | ------------------------------------------------------------------------------- | ---------- |
| Animais ativos        | Fichas do rebanho não arquivadas. Animais externos ficam fora                   | Hoje       |
| Em lactação           | Fêmeas ativas com período que inclui hoje. O dia do fim já está fora do período | Hoje       |
| Lactações a confirmar | Fichas ativas com notícia de lactação sem início conhecido                      | Hoje       |
| Leite individual      | Soma dos lançamentos por animal, com animais e dias medidos                     | Período    |
| Leite no tanque       | Soma das leituras coletivas, com dias lidos                                     | Período    |
| Doses em estoque      | Soma dos saldos, ao lado da soma dos movimentos com sinal                       | Hoje       |

O período inclui as duas datas e usa 30 dias quando não é informado. O dia é o da fazenda, em `America/Sao_Paulo`.

Uma ficha sem sexo informado pode ter lactação registrada. O painel conta só fêmeas e mostra essas fichas em uma linha própria. O resumo na tela do rebanho usa a mesma definição, `indicadoresLactacao`, e um teste compara os dois.

Sem lançamentos, a soma é nula e a tela mostra "Sem medição". Um zero informado continua zero. Leite individual e tanque têm visões separadas e nenhum total cruza os dois.

## CSV

Só o ADMIN exporta. O arquivo ignora a paginação e traz todas as linhas, na ordem da tela, até 100 mil. Cada exportação grava autor, instante, filtros e quantidade de linhas na auditoria.

O formato é UTF-8 com marca de ordem, ponto e vírgula, vírgula decimal e datas em `AAAA-MM-DD`. Um texto que começa com `=`, `+`, `-` ou `@` recebe um apóstrofo, para a planilha não o executar como fórmula. O brinco `-3` sai como `'-3`.

Ao abrir o arquivo com dois cliques, a planilha pode remover os zeros do brinco. Importe como texto e marque a coluna do brinco como textual.

## Busca com acentos

A busca comparava maiúsculas pela regra do servidor. Em um banco com idioma `C`, "são" não encontrava "São João". A consulta agora indica a regra `pg_unicode_fast`, disponível a partir do PostgreSQL 18.
