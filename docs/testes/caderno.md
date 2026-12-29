# Linhagem · Caderno de testes das oito sprints

**29/12/2026 · Ambiente local com dados fictícios · Ampliação do piloto pendente**

Os resultados por cenário são do commit `932ce25`, com a migração `0008_lote_retificacao`. A versão 0.9.0 corrigiu a regra de lactação, reorganizou as suítes e repetiu todos os testes automáticos, sem falhas. O [registro anterior](s1-s2.md) refere-se à primeira execução da Sprint 1 e de parte da Sprint 2.

| Prioridade | Passaram | Só simulação | Decisão pendente | Total |
| ---------- | -------: | -----------: | ---------------: | ----: |
| P0         |       94 |            3 |                0 |    97 |
| P1         |       28 |            2 |                1 |    31 |
| Total      |      122 |            5 |                1 |   128 |

Os três P0 que aguardam a equipe são S8-11, S8-13 e S8-14. A recomendação é manter o controle anterior em paralelo até a conferência presencial. Em caso de divergência de saldo, perda de histórico ou acesso indevido, suspenda a ampliação e registre o incidente.

## Evidência da execução

- Node.js 24.12.0, PostgreSQL 18, Chrome em computador e emulação móvel de 390 × 844. A instalação limpa usou uma cópia dos fontes atuais em pasta temporária, `npm ci` e compilação da API e do Angular. As bases e as pastas de anexos foram criadas para o teste.
- Passaram 94 testes de regressão do Node, 70 do Jest, 9 do Playwright e 4 de publicação. O retorno da API foi verificado em um teste separado. Esses 178 testes incluem casos adicionais e alguns verificam mais de um código do caderno. Na versão 0.9.0 são 96 do Node, 81 do Jest, 9 do Playwright, 4 de publicação e 1 de retorno.
- A regressão curta da página 19 abrange S1-06, S2-03, S3-11, S4-09, S5-14, S6-07, S7-13 e S8-04. O comando `npm run test:demonstracao` seleciona esses códigos. A instalação precisa de `pg_dump` e `pg_restore` 18 para S8-04. O filtro ignora os testes fora desse conjunto. Se algum dos oito códigos ficar sem execução, a demonstração permanece bloqueada.
- Em S5-14 e S6-07, uma barreira no teste conferiu dois identificadores de processo do PostgreSQL antes de liberar a disputa, cada requisição com sua própria transação e chave. A leitura posterior comparou a soma de todo o extrato, o saldo, os eventos e a baixa. S6-05 observou a saída antes de provocar a falha. O rollback desfez também o recibo.
- O ensaio principal criou a cópia em 29/12/2026 às 10h20min05s de São Paulo, 13h20min05s UTC. Havia 10 fichas locais, 1 touro externo, 27 registros de auditoria, 2 lotes, 2 movimentos e 3 documentos. O procedimento de restauração levou 793 ms. Saldo e extrato somaram 7 doses, sem divergências. A validação HTTP dos arquivos e das sessões ocorreu depois da restauração.
- O teste de retorno da API levou 278 ms entre o início da parada e a conferência da nova saída na versão anterior. O teste usa o serviço local, sem troca de imagem Docker, interface antiga ou rede externa. O resultado só vale para a estrutura e os dados compatíveis descritos [no roteiro de operação](../piloto/operacao.md#voltar-à-versão-anterior).
- O fluxo de cancelamento de parto falhou ao alternar entre formulários no celular. Os controles de motivo foram separados e o teste passou a selecionar o formulário do parto. A nova execução passou.

## Aceite na fazenda

As datas e os papéis abaixo são propostas para planejamento. A fazenda ainda precisa designar pessoas e confirmar a agenda. Nenhum aviso foi enviado a terceiros.

| Caso  | Pendência e impacto                                                                                                     | Responsável proposto             | Prazo proposto                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------ |
| S8-08 | Confirmar entrega do alerta de cópia atrasada ao plantão. A saída de erro foi capturada localmente.                     | Operação do sistema              | 04/01/2027                     |
| S8-10 | Observar a busca pelo brinco no celular sem ajuda, para avaliar o uso no campo.                                         | Pessoa que registra os animais   | 05/01/2027                     |
| S8-11 | Conferir dez fichas autorizadas da mesma data, mantendo o caderno anterior. Resolver cada diferença antes da ampliação. | Responsável pelo rebanho         | 05/01/2027                     |
| S8-13 | Confirmar a origem de um evento anterior à abertura e comparar o saldo físico.                                          | Responsável pelo estoque         | 05/01/2027                     |
| S8-14 | Pedir correção de leite e verificar autor, motivo e relatório atualizado.                                               | Responsável pela ordenha e ADMIN | 05/01/2027                     |
| S8-16 | Registrar decisão, nomes, prazos de cada falha e próxima revisão.                                                       | Coordenação da fazenda           | Revisão sugerida em 05/01/2027 |

Enquanto uma operação estiver pendente, anote no controle anterior o brinco, a data do fato, a origem, a quantidade e a pessoa responsável. Antes de reenviar, confira o histórico e o extrato. Em perda de resposta, repita a mesma intenção pela tela. Registre o consumo físico da dose separadamente da correção do cadastro. Use o [roteiro do piloto](../piloto/roteiro-do-piloto.md) para a decisão formal.

## Reprodução e cobertura

Siga a [preparação do projeto](../../README.md#verificação). Use um servidor de teste exclusivo e as variáveis documentadas. O Jest inicia o NestJS com HTTPS local, validação, perfis, cookies e CSRF. Os testes de API deixam a publicação dos arquivos do Angular para a suíte do pacote compilado. A suíte de expressões SQL testa as regras isoladamente no PostgreSQL, sem servidor HTTP.

| Comando                                               | Objetivo                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `npm test`                                            | Compilar a API e executar as suítes sem navegador, com cobertura. |
| `npm run test:unit`, `test:integration` ou `test:e2e` | Rodar um nível de cada vez.                                       |
| `npm run build` e `npm run test:browser`              | Compilar o pacote e verificar publicação e telas.                 |
| `npm run test:demonstracao`                           | Repetir os oito códigos da regressão curta.                       |
| `npm run test:retorno`                                | Ensaiar a troca da API pela última versão etiquetada.             |

Para S8-15, o comando prepara sozinho a última versão com etiqueta `v*`, hoje a `v0.8.0`. Para ensaiar outra, defina `VERSAO_ANTERIOR` com a etiqueta ou o commit. O ensaio cria seu próprio banco e recusa dados que dependam de funcionalidades ausentes no serviço anterior. O workflow o repete antes de montar o piloto.

A cobertura abaixo é da versão 0.9.0 e soma os testes do Node e do Jest sobre todo o código da API. O teste de navegador fica fora. O `npm test` falha abaixo de 90% em linhas, instruções e funções ou de 85% em ramificações. O relatório local fica em `coverage/index.html`, os dados em `coverage/coverage-summary.json` e as capturas fictícias em `.local/evidencias/`.

| Parte      |     Linhas |    Funções | Ramificações |
| ---------- | ---------: | ---------: | -----------: |
| Auditoria  |       100% |       100% |         100% |
| Documentos |     98,45% |       100% |       95,40% |
| Estoque    |       100% |       100% |       95,17% |
| Identidade |       100% |       100% |       90,48% |
| Importação |       100% |       100% |       96,74% |
| Produção   |       100% |     98,33% |       95,68% |
| Rebanho    |     99,88% |       100% |       93,68% |
| Relatórios |       100% |       100% |       94,83% |
| Reprodução |       100% |       100% |       95,89% |
| Sanidade   |       100% |       100% |       96,55% |
| Plataforma |     97,72% |     94,87% |       86,70% |
| Comandos   |     33,33% |     50,00% |       71,05% |
| Partida    |     64,21% |     80,00% |       77,78% |
| **Total**  | **96,09%** | **98,17%** |   **93,17%** |

Comandos e Partida ficam baixos porque `main.ts` e `publicacao.ts` só rodam no teste de publicação, fora desta conta, e `admin.ts` pede respostas no terminal.

## Resultado por cenário

A coluna Plano conserva a prioridade e o tipo sugeridos no caderno. U indica regra isolada, I integração, A API, T tela e M verificação operacional ou manual. Os testes ficam em [regras](../../apps/api/test/unit), [integração](../../apps/api/test/integration), [API](../../apps/api/test/e2e), [navegador e publicação](../../apps/api/test/browser) e [retorno](../../apps/api/test/retorno).

### Sprint 1 · Sessões e permissões

| Caso  | Plano  | Resultado | Evidência                                                                                     |
| ----- | ------ | --------- | --------------------------------------------------------------------------------------------- |
| S1-01 | P0 / I | Passou    | A segunda migração manteve o esquema, as contas e o diário de migrações.                      |
| S1-02 | P0 / A | Passou    | Saúde respondeu 200. A falha do banco resultou em 503 sem detalhes internos.                  |
| S1-03 | P0 / A | Passou    | O cookie identificou a sessão com os campos públicos esperados.                               |
| S1-04 | P0 / A | Passou    | E-mail ausente e senha errada geraram a mesma falha, sem sessão.                              |
| S1-05 | P0 / A | Passou    | Acesso anônimo e administração por operador foram recusados.                                  |
| S1-06 | P0 / A | Passou    | Após logout, a reutilização do cookie falhou.                                                 |
| S1-07 | P0 / I | Passou    | A proteção do último administrador valeu para bloqueio e troca de perfil.                     |
| S1-08 | P0 / A | Passou    | O cookie do operador bloqueado perdeu acesso de escrita.                                      |
| S1-09 | P0 / A | Passou    | CSRF ausente e origem divergente deram 403. A ficha manteve a versão.                         |
| S1-10 | P0 / A | Passou    | O servidor HTTPS local emitiu um cookie restrito ao host com HttpOnly, Secure e SameSite=Lax. |
| S1-11 | P0 / I | Passou    | A mesma senha fictícia produziu hashes Argon2id distintos e verificáveis.                     |
| S1-12 | P0 / I | Passou    | A inatividade e o prazo absoluto revogaram as sessões de forma independente.                  |
| S1-13 | P1 / A | Passou    | A 11ª tentativa foi bloqueada e o login voltou a funcionar depois da janela.                  |
| S1-14 | P1 / T | Passou    | A sessão vencida voltou à entrada no celular e os dados privados saíram da tela.              |
| S1-15 | P0 / I | Passou    | Os registros de acesso e erro omitiram credenciais, e-mail e corpo de login.                  |
| S1-16 | P1 / M | Passou    | Instalação em pasta limpa, compilação e testes com variáveis documentadas.                    |

### Sprint 2 · Cadastro e histórico

| Caso  | Plano  | Resultado | Evidência                                                                                                 |
| ----- | ------ | --------- | --------------------------------------------------------------------------------------------------------- |
| S2-01 | P0 / A | Passou    | A criação de Mimosa retornou 201. A leitura preservou UUID, 0047 e nascimento nulo.                       |
| S2-02 | P0 / U | Passou    | A normalização preservou AB07, 0047 e 47 como três códigos distintos.                                     |
| S2-03 | P0 / I | Passou    | O índice recusou a duplicata em outra conexão e a API respondeu 409.                                      |
| S2-04 | P0 / A | Passou    | Brinco vazio ou em branco gerou erro de campo sem ficha parcial.                                          |
| S2-05 | P1 / A | Passou    | Com relógio fixo, amanhã falhou e hoje e nulo foram aceitos.                                              |
| S2-06 | P1 / A | Passou    | A busca distinguiu as homônimas pelos brincos e UUIDs.                                                    |
| S2-07 | P0 / A | Passou    | O DTO recusou id e versao na criação.                                                                     |
| S2-08 | P1 / A | Passou    | UUID inexistente retornou 404 e identificador inválido retornou 400.                                      |
| S2-09 | P0 / A | Passou    | Só o nome e a versão mudaram na correção.                                                                 |
| S2-10 | P0 / I | Passou    | Duas edições da versão 1 produziram 200 e 409. A releitura confirmou a vencedora.                         |
| S2-11 | P0 / A | Passou    | A ficha arquivada saiu da lista ativa e manteve o UUID na consulta de arquivadas.                         |
| S2-12 | P0 / I | Passou    | A tentativa de reutilizar o brinco falhou. A reativação manteve a identidade.                             |
| S2-13 | P1 / A | Passou    | Oito páginas de 25 retornaram 200 UUIDs locais distintos, sem o touro externo.                            |
| S2-14 | P1 / A | Passou    | O limite de 100 funcionou. Limite 101 e ordenação indevida deram 400.                                     |
| S2-15 | P1 / T | Passou    | Após editar 0047 no celular, a busca e o filtro de sexo permaneceram. A ficha foi relida após recarregar. |
| S2-16 | P0 / T | Passou    | Duas abas geraram conflito. Recarregar preservou o rascunho, o motivo e a alteração da primeira aba.      |

### Sprint 3 · Importação e filiação

| Caso  | Plano  | Resultado | Evidência                                                                                  |
| ----- | ------ | --------- | ------------------------------------------------------------------------------------------ |
| S3-01 | P1 / A | Passou    | O cabeçalho do modelo foi conferido e o arquivo aceito ao reenviar.                        |
| S3-02 | P0 / A | Passou    | A prévia tinha duas linhas válidas e a tabela de animais continuou vazia.                  |
| S3-03 | P1 / I | Passou    | São José e o campo entre aspas com ponto e vírgula sobreviveram à confirmação.             |
| S3-04 | P0 / A | Passou    | As linhas 2 e 4 com 0047 foram marcadas e a confirmação bloqueada.                         |
| S3-05 | P0 / I | Passou    | O cadastro existente permaneceu intacto e os dois novos não entraram.                      |
| S3-06 | P1 / A | Passou    | O arquivo sem brinco indicou o cabeçalho. A data impossível apontou linha 2 e nascimento.  |
| S3-07 | P1 / A | Passou    | A prévia aceitou 1.000 linhas e rejeitou 1.001, sem carga parcial.                         |
| S3-08 | P1 / T | Passou    | No navegador, uma nova prévia substituiu a inválida. A confirmação usou a carga corrigida. |
| S3-09 | P0 / A | Passou    | O operador recebeu 403. Outro administrador recebeu 404 sem conteúdo privado.              |
| S3-10 | P0 / A | Passou    | A validade vencida impediu a confirmação com PREVIA_EXPIRADA.                              |
| S3-11 | P0 / I | Passou    | Confirmações concorrentes devolveram o mesmo recibo e geraram duas fichas.                 |
| S3-12 | P0 / I | Passou    | O brinco criado no intervalo impediu a carga inteira. Só a ficha manual ficou.             |
| S3-13 | P1 / A | Passou    | Mãe e fonte foram preservadas, com pai desconhecido.                                       |
| S3-14 | P0 / U | Passou    | A regra isolada recusou o próprio animal e a repetição do mesmo UUID.                      |
| S3-15 | P0 / I | Passou    | A tentativa de fechar o ciclo A, B e C falhou. A ascendência anterior ficou intacta.       |
| S3-16 | P0 / I | Passou    | Na filiação recíproca concorrente, uma alteração venceu e a árvore terminou sem ciclo.     |

### Sprint 4 · Lactação, produção e saúde

| Caso  | Plano  | Resultado | Evidência                                                                                             |
| ----- | ------ | --------- | ----------------------------------------------------------------------------------------------------- |
| S4-01 | P0 / U | Passou    | A regra SQL isolada incluiu 01 e 09/01/2026 e excluiu 10/01.                                          |
| S4-02 | P0 / I | Passou    | O período adjacente iniciou em 10/01. A sobreposição de 09/01 falhou.                                 |
| S4-03 | P0 / I | Passou    | A disputa por dois períodos abertos deixou somente um.                                                |
| S4-04 | P0 / A | Passou    | Fim igual ou anterior ao início deu 400.                                                              |
| S4-05 | P1 / T | Passou    | A ficha exibiu a pendência sem inventar data inicial.                                                 |
| S4-06 | P0 / A | Passou    | Zero ficou salvo e a medição negativa foi rejeitada.                                                  |
| S4-07 | P0 / I | Passou    | O segundo total no mesmo dia não alterou o lançamento.                                                |
| S4-08 | P1 / T | Passou    | A tela enviou 25.50 como texto e exibiu 25,50 L na lista retornada.                                   |
| S4-09 | P0 / U | Passou    | Dois dias medidos somaram 52,50 L, com média de 26,25 L.                                              |
| S4-10 | P0 / U | Passou    | Zero no dia 11 manteve 52,50 L e reduziu a média para 17,50 L em três dias.                           |
| S4-11 | P0 / I | Passou    | O tanque registrou 500 L. O total individual permaneceu 52,50 L.                                      |
| S4-12 | P0 / A | Passou    | A correção de 25,50 para 26,50 resultou em 53,50 L com autor, motivo e valores anterior e posterior.  |
| S4-13 | P0 / A | Passou    | A versão repetida do tanque recebeu 409. A primeira correção prevaleceu.                              |
| S4-14 | P1 / A | Passou    | A observação ficou na matriz correta sem diagnóstico.                                                 |
| S4-15 | P0 / A | Passou    | A correção sem motivo falhou. A válida preservou texto anterior e justificativa.                      |
| S4-16 | P1 / T | Passou    | O celular diferenciou zero dias medidos de falha de consulta e recuperou a lista ao tentar novamente. |

### Sprint 5 · Catálogo e estoque

| Caso  | Plano  | Resultado | Evidência                                                                             |
| ----- | ------ | --------- | ------------------------------------------------------------------------------------- |
| S5-01 | P0 / I | Passou    | O touro foi ligado ao ancestral externo pelo mesmo UUID sem alterar a contagem local. |
| S5-02 | P0 / I | Passou    | A repetição da central e do código recebeu 409.                                       |
| S5-03 | P1 / A | Passou    | O filtro pelo UUID do fornecedor trouxe somente seu lote.                             |
| S5-04 | P0 / A | Passou    | Referências inexistentes foram recusadas sem deixar lotes órfãos.                     |
| S5-05 | P0 / I | Passou    | Só a combinação repetida foi rejeitada. Outro fornecedor pôde usar L1.                |
| S5-06 | P1 / T | Passou    | O celular exibiu Desconhecido e R$ 0,00 em lotes distintos.                           |
| S5-07 | P0 / A | Passou    | O saldo começou em zero e a edição direta falhou.                                     |
| S5-08 | P0 / A | Passou    | Após a entrada, trocar touro ou fornecedor recebeu 409 e os vínculos permaneceram.    |
| S5-09 | P0 / I | Passou    | Entrada, perda e estorno preservaram três movimentos, com saldos de 10, 8 e 10.       |
| S5-10 | P0 / U | Passou    | O validador recusou 0, −1 e 1,5 e aceitou 1.                                          |
| S5-11 | P0 / I | Passou    | Com dez doses, a saída de 11 falhou sem alterar o extrato e a de 10 zerou o saldo.    |
| S5-12 | P0 / A | Passou    | O reenvio da entrada devolveu o mesmo recibo e somou dez uma vez.                     |
| S5-13 | P0 / A | Passou    | A mesma chave com quantidade 12 recebeu 409.                                          |
| S5-14 | P0 / I | Passou    | Duas conexões sincronizadas disputaram uma dose. Uma saída, um conflito e saldo zero. |
| S5-15 | P0 / I | Passou    | O segundo estorno e o estorno do inverso falharam. Extrato e saldo conferiram.        |
| S5-16 | P0 / A | Passou    | O ajuste por operador recebeu 403. ADMIN sem motivo recebeu 400.                      |

### Sprint 6 · Inseminações e nascimentos

| Caso  | Plano  | Resultado | Evidência                                                                                                                                              |
| ----- | ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S6-01 | P0 / I | Passou    | O touro veio do lote. A inseminação apontou para a única saída e o saldo zerou.                                                                        |
| S6-02 | P0 / A | Passou    | O evento histórico entrou com fonte e preservou uma dose.                                                                                              |
| S6-03 | P0 / A | Passou    | As duas origens incompletas falharam antes de qualquer baixa.                                                                                          |
| S6-04 | P0 / I | Passou    | Lotes sem saldo ou inativos não geraram evento, saída ou recibo de sucesso.                                                                            |
| S6-05 | P0 / I | Passou    | Antes da inserção do evento havia uma saída e saldo zero. A falha reverteu tudo e a mesma chave funcionou depois.                                      |
| S6-06 | P0 / A | Passou    | A repetição após descartar a resposta recuperou os mesmos UUIDs sem nova baixa.                                                                        |
| S6-07 | P0 / I | Passou    | Dois PIDs distintos do PostgreSQL chegaram à barreira com uma dose. A vencedora recebeu 201 e a outra 409. Um evento, uma saída vinculada e um recibo. |
| S6-08 | P0 / A | Passou    | A tentativa anônima recebeu 401 e CONSULTA recebeu 403 sem efeitos.                                                                                    |
| S6-09 | P0 / A | Passou    | Resultado e parto em 09/01 foram recusados para a inseminação de 10/01.                                                                                |
| S6-10 | P1 / I | Passou    | Dois resultados e uma retificação permaneceram acessíveis. O novo registro apontou para o corrigido.                                                   |
| S6-11 | P0 / A | Passou    | O cancelamento por erro sem uso repôs uma dose uma vez e guardou a justificativa.                                                                      |
| S6-12 | P0 / I | Passou    | O cancelamento com consumo físico manteve o saldo e a decisão de uso.                                                                                  |
| S6-13 | P0 / A | Passou    | O estorno avulso da saída vinculada foi impedido.                                                                                                      |
| S6-14 | P0 / I | Passou    | Vincular o evento de outra matriz falhou sem criar filiação.                                                                                           |
| S6-15 | P0 / I | Passou    | O parto gemelar gravou a mesma mãe sem inferir pai. Reutilizar uma cria falhou.                                                                        |
| S6-16 | P1 / T | Passou    | O histórico ordenou pela data do fato, com UUID no empate de eventos sem hora. A origem histórica ficou visível.                                       |

### Sprint 7 · Documentos, painel e CSV

| Caso  | Plano  | Resultado | Evidência                                                                                                                            |
| ----- | ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| S7-01 | P0 / A | Passou    | PDF, JPEG e PNG voltaram pelos vínculos corretos com o mesmo SHA-256.                                                                |
| S7-02 | P0 / A | Passou    | Texto com extensão PDF e conteúdo de tipo divergente foram rejeitados.                                                               |
| S7-03 | P1 / A | Passou    | O limite de 10 MiB foi aceito. Um byte acima recebeu 413.                                                                            |
| S7-04 | P0 / A | Passou    | Sem vínculo e com dois vínculos, o envio foi recusado.                                                                               |
| S7-05 | P0 / A | Passou    | CONSULTA não recebeu metadados nem conteúdo pelo UUID conhecido.                                                                     |
| S7-06 | P0 / I | Passou    | A falha ao gravar o arquivo não publicou registro. O envio seguinte funcionou.                                                       |
| S7-07 | P1 / I | Passou    | Dois conteúdos com o mesmo nome foram recuperados individualmente.                                                                   |
| S7-08 | P1 / T | Passou    | No celular, o envio interrompido preservou o arquivo e a ficha. A nova tentativa permitiu baixar o conteúdo.                         |
| S7-09 | P0 / I | Passou    | Quatro fichas locais, uma arquivada e um touro externo resultaram em três ativas.                                                    |
| S7-10 | P0 / I | Passou    | O painel distinguiu duas lactações documentadas e uma pendência.                                                                     |
| S7-11 | P0 / A | Passou    | Com o filtro de 10 a 12/01, o painel separou 52,50 L individuais de 500 L do tanque.                                                 |
| S7-12 | P1 / I | Passou    | A auditoria incluiu a meia-noite inicial e o último milissegundo do dia final em São Paulo e excluiu a meia-noite seguinte.          |
| S7-13 | P0 / A | Passou    | Com página de 25, a exportação trouxe 31 brincos distintos e cabeçalho. A auditoria registrou autor, filtro e quantidade.            |
| S7-14 | P0 / A | Passou    | OPERADOR recebeu 403 e relatório desconhecido recebeu 404.                                                                           |
| S7-15 | P0 / I | Passou    | A célula iniciada por igual foi marcada como texto. Acento, aspas e separador interno permaneceram.                                  |
| S7-16 | P1 / T | Passou    | Os seis cartões abriram relatórios com os valores correspondentes. Limpar filtros retirou os parâmetros e permitiu voltar ao painel. |

### Sprint 8 · Recuperação e piloto

| Caso  | Plano  | Resultado | Evidência                                                                                                                                              |
| ----- | ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S8-01 | P0 / M | Passou    | A cópia limpa iniciou a aplicação com migrações, saúde, login, painel e logout em ambiente isolado.                                                    |
| S8-02 | P0 / I | Passou    | A migração de 0007 para 0008 preservou lote, touro, fornecedor, autor, movimento e saldo. Duas execuções aplicaram a mudança uma vez.                  |
| S8-03 | P0 / M | Passou    | A restauração em base vazia conferiu tabelas, fichas, auditoria, histórico, extrato e painel.                                                          |
| S8-04 | P0 / M | Passou    | O novo login abriu o PDF, o JPEG e o PNG restaurados. Os três resumos SHA-256 conferiram.                                                              |
| S8-05 | P0 / A | Passou    | Os três cookies anteriores receberam 401 na instalação restaurada. Novo login funcionou.                                                               |
| S8-06 | P0 / I | Passou    | Os lotes tinham saldos 7 e 0, iguais às somas dos movimentos, inclusive no lote sem movimento.                                                         |
| S8-07 | P0 / M | Passou    | Uma cópia sem anexo foi rejeitada antes de criar tabelas no destino.                                                                                   |
| S8-08 | P1 / M | Simulação | O verificador de 26 horas saiu com erro e indicou a última cópia íntegra. O recebimento pela pessoa de plantão depende do canal real.                  |
| S8-09 | P0 / A | Passou    | ADMIN filtrou auditoria por recurso e usuário. OPERADOR recebeu 403.                                                                                   |
| S8-10 | P1 / M | Simulação | O navegador móvel localizou Mimosa por 0047. Falta observar a pessoa que fará os registros sem ajuda.                                                  |
| S8-11 | P0 / M | Simulação | As dez fichas fictícias coincidiram com o caderno de referência. A conferência das dez fichas autorizadas cabe à equipe.                               |
| S8-12 | P0 / T | Passou    | O navegador perdeu a resposta após a gravação. O reenvio repetiu a chave e o banco manteve um evento e uma baixa.                                      |
| S8-13 | P0 / M | Simulação | Um evento anterior ao inventário ficou identificado como histórico e não consumiu estoque. A equipe ainda precisa conferir um caso do piloto.          |
| S8-14 | P0 / M | Simulação | A correção fictícia deixou autor e motivo e o painel mostrou 53,50 L. Falta percorrer a solicitação com a equipe.                                      |
| S8-15 | P0 / M | Passou    | O retorno da API a 8623da6 em dados compatíveis preservou o histórico e permitiu movimentar o estoque. O cenário incompatível foi bloqueado no ensaio. |
| S8-16 | P1 / M | Pendente  | A recomendação técnica é manter o controle anterior. A decisão formal, a pessoa responsável e a data acordada dependem da fazenda.                     |
