# Decisões do piloto e da recuperação

## Uma versão, um pacote

A API entrega as telas em produção. Assim, a tela e a API sempre têm a mesma versão, e voltar troca uma imagem só. A política de conteúdo impede programas embutidos na página. Uma tela aberta durante a troca avisa que há versão nova e espera a pessoa recarregar.

Há duas imagens com os mesmos arquivos. `app` atende as pessoas. `operacao` traz as ferramentas do PostgreSQL e só roda quando chamada, para migrar, copiar e criar contas.

## Acesso mínimo

A API usa um papel próprio no banco. Ele lê e grava linhas, sem criar, alterar ou remover tabelas. Também não altera nem apaga auditoria, movimentos, documentos ou resultados. Uma falha na API não consegue reescrever a trilha. A migração concede esses acessos com o papel dono.

O banco fica em uma rede sem saída e sem porta publicada. Os processos da aplicação rodam sem privilégios e com o sistema de arquivos somente para leitura.

`PROXIES` diz quantos servidores de passagem são confiáveis. Com ele, o limite de tentativas de entrada conta cada aparelho em separado. Um endereço inventado pelo aparelho não entra na conta.

## Migração com cópia

Em produção, a migração procura uma cópia íntegra, de até uma hora e da mesma estrutura. Sem ela, recusa. Um banco novo fica dispensado.

A API não inicia com migração pendente. Se o banco estiver à frente, ela inicia e avisa. Isso permite voltar a versão. A compatibilidade precisa ser ensaiada e anotada na [tabela](../piloto/operacao.md#voltar-à-versão-anterior).

A migração `0007` só cria um índice na auditoria, por isso a versão anterior continua funcionando.

## Conteúdo da cópia

A cópia do banco e a lista de anexos partem do mesmo instante, mesmo com pessoas lançando. O manifesto guarda a contagem e um resumo por tabela, o saldo e o extrato, e o resumo de cada arquivo.

Sessões e tentativas de entrada ficam de fora. Quem restaura entra de novo. Uma sessão encerrada depois da cópia não volta a valer.

Se um anexo estiver ausente ou alterado, a cópia falha. Guardar uma cópia incompleta sem aviso seria pior.

A restauração nunca grava sobre dados existentes. Ao terminar, compara o conteúdo com o manifesto e registra a ação na auditoria. O comando não cifra nem envia a cópia para outro lugar.

## Auditoria

Só o ADMIN consulta. Os filtros são entidade, registro, período, autor e ação. As duas datas entram no período. A tela mostra os campos que mudaram e abre a ficha do animal.

## Ensaio local

Em 28/12/2026, no computador de desenvolvimento, com dados fictícios, bancos descartáveis, a API em modo de produção e HTTPS com certificado de teste. O pacote tinha só os arquivos e as dependências que a imagem recebe.

| Passo                                                       | Resultado                                        | Tempo |
| ----------------------------------------------------------- | ------------------------------------------------ | ----- |
| Migrar sem cópia                                            | Recusado                                         |       |
| Copiar o banco da versão anterior                           | 202 fichas, 1 anexo de 3 MB, 9 doses             | 1,0 s |
| Migrar para `0007` e repetir                                | Uma migração na primeira vez, nenhuma na segunda | 1,5 s |
| Iniciar a versão nova                                       | Disponível                                       | 2,9 s |
| Verificar a publicação                                      | 10 de 10 itens, com a sessão encerrada recusada  | 0,2 s |
| Voltar à versão da Sprint 7                                 | Leu o que a nova gravou e baixou 2 doses         | 1,7 s |
| Copiar de novo                                              | 7 doses em saldo e no extrato                    | 0,5 s |
| Restaurar em banco e pasta separados                        | Nenhum lote divergente                           | 1,2 s |
| Comparar 9 consultas e o anexo com o original               | Iguais. A sessão antiga foi recusada             | 4,3 s |
| Achar o 0047, abrir o anexo, ver extrato e painel no Chrome | 7 doses, 191 animais ativos. Saída confirmada    | 2,6 s |

O tempo de comparação inclui iniciar a instalação restaurada. A versão da Sprint 7 rodou em modo de desenvolvimento, sem as telas. Os tempos servem para este volume e este computador.

As imagens não rodaram nesse computador, porque o Docker não estava ativo. Elas foram construídas e executadas no GitHub em 29/12/2026, com migração, HTTPS, cópia e conferência.

## O que falta verificar

- Instalar no servidor escolhido, com certificado e conexão reais.
- Restaurar com uma pessoa da fazenda seguindo o roteiro.
- Comparar com a página 29 do manual, que não foi recebida.
- Concluir o [roteiro do piloto](../piloto/roteiro-do-piloto.md) e registrar a decisão de liberar ou adiar.
