# Linhagem

Sistema em português para o rebanho leiteiro holandês de uma fazenda, com genealogia, produção, saúde, estoque de doses e reprodução. A Sprint 1 entrega entrada, consulta da sessão, saída e administração de usuários. A Sprint 2 entrega a ficha do animal, com busca pelo brinco, correção com controle de versão, arquivamento, reativação e histórico. A Sprint 3 entrega a importação por CSV com prévia e a filiação declarada. A Sprint 4 entrega períodos de lactação, leite diário por animal, total do tanque e ocorrências sanitárias. A Sprint 5 entrega o catálogo de touros, os fornecedores e o estoque de doses por lote, com extrato e estorno. A Sprint 6 entrega inseminações com baixa de dose, resultados, partos e o histórico por data do fato. A Sprint 7 entrega documentos privados, painel, relatórios e exportação em CSV. A Sprint 8 entrega a consulta da auditoria, cópias com restauração conferida, a publicação para o piloto e o roteiro de validação. O banco começa vazio.

**A validação de campo está em aberto.** O piloto só foi simulado com dados fictícios. Não use esta versão no dia a dia antes da conciliação com a equipe e da decisão registrada no [roteiro do piloto](docs/piloto/roteiro-do-piloto.md).

## Executar a partir de uma cópia limpa

Instale Node.js 24.12 ou superior da série 24, npm e Docker Compose. Execute os comandos na raiz. No PowerShell, use `npm.cmd` se a política local bloquear o atalho `npm.ps1`.

1. Instale as versões do lockfile com `npm ci`.
2. Copie `.env.example` para `.env`. Defina uma senha local exclusiva em `POSTGRES_PASSWORD`. Uma alternativa é executar o comando abaixo em uma cópia nova. Ele gera o segredo e recusa sobrescrever um arquivo existente.

   ```sh
   node -e "const f=require('node:fs'); f.writeFileSync('.env', f.readFileSync('.env.example','utf8').replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD='+require('node:crypto').randomBytes(32).toString('hex')), {flag:'wx'})"
   ```

3. Suba os bancos e aplique o SQL versionado.

   ```sh
   npm run db:up
   npm run db:migrate
   ```

4. Crie o primeiro administrador com `npm run admin:criar`. Informe nome, e-mail e uma senha de 12 a 256 caracteres nos prompts locais. A senha é mascarada e confirmada. O comando aceita apenas a criação do primeiro administrador ativo.
5. Execute `npm run dev` e abra [Linhagem](http://localhost:4200). A interface encaminha `/api` para `127.0.0.1:3000`. Encerre com Ctrl+C.
6. Entre como administrador e abra **Usuários → Criar acesso**. Crie um operador, encerre a sessão e entre com essa conta. Em **Rebanho**, cadastre o brinco fictício **0047** e abra a ficha. O administrador pode corrigir ou arquivar com motivo. **Consulta** permite leitura. Os testes exercitam a negativa administrativa diretamente pela API.

Os volumes do Compose persistem ao executar `docker compose --env-file .env -f infra/compose.yaml down`. As portas padrão são 55432 para uso e 55433 para testes, ambas em loopback. Para usar PostgreSQL já instalado, configure `DATABASE_URL` e `TEST_DATABASE_URL` apontando para bases distintas e prossiga a partir da migração. O nome da base de testes termina em `_test` e seu usuário precisa de `CREATEDB` para os testes isolados.

## Dados fictícios

Para conferir navegação e totais, crie fichas fictícias em uma base de experimentação sem animais. O padrão são 10 fichas e o segundo comando cria 200, das quais 190 ativas.

```sh
npm run carga:ficticia
npm run carga:ficticia -- 200
```

Os brincos começam em 0501 e o 0047 fica livre para a demonstração. O comando recusa uma base que já tenha animais e o modo de produção. As fichas criadas não têm exclusão pela aplicação, então use uma base que possa ser descartada.

## Organização

- `apps/api/src/modulos` contém identidade, rebanho, produção, sanidade, estoque, reprodução, documentos, relatórios e auditoria. NestJS aplica autorização global, validação estrita e tratamento de erros em `/api/v1`.
- `apps/api/src/plataforma` contém a configuração, a conexão Drizzle e o esquema PostgreSQL. O SQL e os metadados para as próximas migrações ficam em `apps/api/drizzle`. Após alterar o esquema, gere uma migração com `npm run db:generate` e revise o SQL.
- `apps/web/src/app` contém as rotas Angular, o cliente HTTP de sessão, os formulários reativos e as telas. A fotografia da entrada é ilustrativa e foi gerada para o projeto.
- `infra/compose.yaml` sobe as duas instâncias com volumes e verificação de saúde. O banco, os volumes e os cookies usam o nome interno `rebanho`. Trocar esse nome separaria uma instalação existente dos seus dados.
- `infra/piloto` contém as imagens, a rede privada e o HTTPS do piloto. As instruções estão em [operação do piloto](docs/piloto/operacao.md).

## Contrato HTTP

Os caminhos abaixo usam o prefixo `/api/v1`. Escritas exigem o cabeçalho `Origin` igual a `APP_ORIGIN`, o cookie recebido e `X-CSRF-Token`. O token pré-login vem de `GET /auth/csrf`. Após entrar, use o token de sessão devolvido no cabeçalho de login ou de `GET /auth/eu`. O cliente Angular faz essa troca automaticamente.

| Método     | Rota                   | Resultado                                                                                                                    |
| ---------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| GET        | /saude                 | 200 disponível ou 503 quando a consulta ao banco falha                                                                       |
| GET        | /auth/csrf             | Cookie temporário e JSON com csrfToken                                                                                       |
| POST       | /auth/login            | E-mail e senha, 200 com id, nome e perfil e cookie HttpOnly. Credenciais inválidas retornam 401                              |
| GET        | /auth/eu               | 200 com id, nome e perfil, ou 401                                                                                            |
| POST       | /auth/logout           | 204, revoga a sessão e expira o cookie                                                                                       |
| GET, POST  | /usuarios              | ADMIN lista contas ou cria uma com nome, email, senha e perfil. Criação retorna 201                                          |
| PATCH      | /usuarios/:id          | ADMIN envia versao, motivo e ativo ou perfil. Revoga as sessões afetadas                                                     |
| GET, POST  | /animais               | Consulta autenticada. ADMIN e OPERADOR cadastram brinco e, se conhecidos, nome, sexo, raca e nascimento. Criação retorna 201 |
| GET, PATCH | /animais/:id           | Consulta da ficha. ADMIN corrige enviando versao, motivo e somente os campos alterados                                       |
| POST       | /animais/:id/arquivar  | ADMIN envia versao e motivo. Retorna 200 com a ficha arquivada                                                               |
| POST       | /animais/:id/reativar  | ADMIN envia versao, motivo e o brinco conferido no animal. Retorna 200                                                       |
| GET        | /animais/:id/historico | Fatos paginados pela data, com a origem de cada item                                                                         |

Exemplo de corpo de criação de ficha, com data civil e identificação textual.

```json
{ "brinco": "0047", "nome": "Mimosa", "sexo": "F", "raca": "HOLANDESA", "nascimento": null }
```

Exemplo de resposta a uma segunda criação com o mesmo brinco, HTTP 409.

```json
{
  "codigo": "BRINCO_EM_USO",
  "campo": "brinco",
  "mensagem": "Já existe um animal com este brinco, ativo ou arquivado.",
  "requisicaoId": "4c107e93-a0ab-4ffb-8ad0-749132649aa5"
}
```

Entrada inválida retorna 400 com o campo recusado. Corpos JSON acima de 100 KB e arquivos CSV acima de 256 KB retornam 413.

Listas retornam `itens`, `total`, `pagina` e `limite`, com 25 itens por padrão e máximo de 100. Usuários aceitam `ordenar=nome|email`. Animais aceitam `busca`, `situacao=ativos|arquivados|todos`, `sexo=F|M|DESCONHECIDO`, `lactacao=DOCUMENTADA|PENDENTE` e `ordenar=brinco|nome`. O desempate é por UUID. A lista traz somente animais do rebanho, salvo com `origem=EXTERNO|TODAS`. Campos ausentes são nulos na API e aparecem como não informados na tela. A ficha conserva o UUID nas trocas de brinco.

Uma versão antiga retorna 409 com o código `VERSAO_DESATUALIZADA`. A tela oferece recarregar a ficha, mantém os campos digitados e atualiza os demais. Nascimento futuro, na data de America/Sao_Paulo, retorna 400.

## Importação e filiação

| Método | Rota                          | Resultado                                                                                                         |
| ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| GET    | /importacoes/modelo           | ADMIN baixa o CSV com cabeçalho e um exemplo fictício                                                             |
| POST   | /importacoes?arquivo=nome.csv | ADMIN envia o CSV com `Content-Type: text/csv`. Retorna 201 com id, expiraEm, contagens e erros por linha e campo |
| GET    | /importacoes/:id              | Prévia ou recibo, somente para o ADMIN que enviou                                                                 |
| POST   | /importacoes/:id/confirmar    | Cria todas as fichas ou nenhuma. Repetir devolve o mesmo recibo                                                   |
| PUT    | /animais/:id/filiacao         | ADMIN envia paiId, maeId, fonte e versao. Nulo mantém o vínculo desconhecido                                      |
| GET    | /animais/:id/ancestrais       | Pais e avós conhecidos, com fonte e data do registro                                                              |

O arquivo usa UTF-8, ponto e vírgula e o cabeçalho `brinco;nome;sexo;nascimento`, com `raca` opcional. O limite é de 1.000 animais. A prévia vale por uma hora. Uma linha com erro bloqueia a carga inteira.

Para a demonstração, em uma base sem esses brincos, envie [animais-com-conflito.csv](docs/exemplos/animais-com-conflito.csv) e depois [animais-corrigido.csv](docs/exemplos/animais-corrigido.csv).

Exemplo de filiação com apenas a mãe conhecida.

```json
{
  "paiId": null,
  "maeId": "4c107e93-a0ab-4ffb-8ad0-749132649aa5",
  "fonte": "Caderno de partos",
  "versao": 1
}
```

Um vínculo que forme ciclo retorna 409 com o código `CICLO_GENEALOGICO`. Sexo ou nascimento que contradiga a filiação retorna 409 com `FILIACAO_INCOERENTE`.

## Lactação, leite e saúde

| Método    | Rota                                     | Resultado                                                                                             |
| --------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET, POST | /animais/:id/lactacoes                   | Lista ou abre um período com inicio e, se encerrado, fim                                              |
| PATCH     | /lactacoes/:id                           | Envia versao, motivo e inicio ou fim. OPERADOR fecha um período aberto. ADMIN também corrige e reabre |
| POST      | /animais/:id/lactacao-pendente           | Marca a ficha para revisão com data e fonte, sem início                                               |
| POST      | /animais/:id/lactacao-pendente/descartar | ADMIN descarta a pendência com motivo                                                                 |
| GET       | /lactacoes/resumo                        | Fêmeas ativas com período que inclui hoje e, à parte, fichas sem sexo e pendentes                     |
| GET, POST | /animais/:id/producoes                   | Consulta com de e ate ou lança data, litros e origem                                                  |
| PATCH     | /producoes/:id                           | ADMIN corrige litros ou data com versao e motivo                                                      |
| GET, POST | /tanque                                  | Total coletivo por data, com o mesmo formato                                                          |
| PATCH     | /tanque/:id                              | ADMIN corrige o total ou a data com versao e motivo                                                   |
| GET, POST | /animais/:id/ocorrencias                 | Lista ou inclui data, tipo, descricao, categoria e responsavel                                        |
| PATCH     | /ocorrencias/:id                         | ADMIN corrige os campos enviados com versao e motivo                                                  |

ADMIN e OPERADOR incluem registros. Todos os perfis consultam.

O campo `fim` é o primeiro dia fora do período. Assim, um período pode começar no dia em que o anterior termina. Sobreposição e segunda lactação aberta retornam 409 com `PERIODO_SOBREPOSTO`.

Litros trafegam como texto decimal, com até duas casas.

```json
{ "data": "2026-01-10", "litros": "25.50", "origem": "Medidor da ordenha" }
```

As consultas aceitam até 366 dias e, sem parâmetros, trazem os últimos 30. A resposta traz `totalLitros`, `diasMedidos` e `mediaLitros`. Um dia sem lançamento não entra na média. Um zero informado entra. Um segundo total no mesmo dia retorna 409 com `DIA_JA_LANCADO`.

## Catálogo e estoque

| Método    | Rota                     | Resultado                                                                                                 |
| --------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| GET, POST | /fornecedores            | Lista com busca ou cadastra nome, documento e contato                                                     |
| GET, POST | /touros                  | Lista com saldo e lotes ou cria o perfil comercial com central e codigo                                   |
| GET, POST | /lotes                   | Filtra por touroId, fornecedorId e disponivel=true ou cria um lote com saldo zero                         |
| GET       | /lotes/:id               | Saldo, custo, localização, entradas, saídas e indicação de divergência                                    |
| PATCH     | /lotes/:id               | ADMIN corrige os dados com versao e motivo. Recusa saldo e, após o primeiro movimento, touro e fornecedor |
| GET, POST | /lotes/:id/movimentos    | Extrato paginado ou novo movimento                                                                        |
| POST      | /movimentos/:id/estornar | ADMIN cria o movimento inverso uma única vez, com motivo                                                  |
| POST      | /lotes/:id/conciliar     | ADMIN encerra uma divergência com contagem e motivo                                                       |

Um touro novo envia `nome`, `central` e `codigo` e cria uma ficha externa. Um animal já cadastrado envia `animalId` no lugar do nome.

O custo usa `custoSituacao=DESCONHECIDO|INFORMADO|DOACAO`. `custoCentavos` é um inteiro e só acompanha `INFORMADO`.

Movimento, estorno e conciliação exigem `Idempotency-Key` com um UUID por operação. A mesma chave com o mesmo conteúdo devolve o recibo original. Com outro conteúdo, retorna 409 com `CHAVE_REUTILIZADA`.

```http
POST /api/v1/lotes/{id}/movimentos
Idempotency-Key: 6fb7a6e7-9d53-4a4b-8a9e-0d3c0c7b7a11

{ "tipo": "ENTRADA", "quantidade": 10, "motivo": "Compra" }
```

Os tipos são `ENTRADA`, `SAIDA`, `AJUSTE_ENTRADA` e `AJUSTE_SAIDA`. Os ajustes exigem ADMIN. A quantidade é um inteiro positivo e o servidor define o sinal. Uma saída maior que o saldo retorna 409 com `SALDO_INSUFICIENTE` e não grava movimento.

Se o saldo divergir da soma dos movimentos, as baixas do lote retornam 409 com `SALDO_DIVERGENTE` até a conciliação. As regras estão em [catálogo e estoque](docs/decisoes/catalogo-e-estoque.md).

## Inseminações e partos

| Método    | Rota                         | Resultado                                                                               |
| --------- | ---------------------------- | --------------------------------------------------------------------------------------- |
| GET, POST | /inseminacoes                | Busca por matrizId, de e ate ou registra um evento com `Idempotency-Key`                |
| GET       | /inseminacoes/:id            | Evento, movimento, devolução e resultados                                               |
| POST      | /inseminacoes/:id/resultados | Inclui data, resultado, responsavel e observacao. Preserva os anteriores                |
| POST      | /inseminacoes/:id/cancelar   | ADMIN envia motivo e, no registro atual, doseUsada. Devolve a dose somente se for falso |
| GET, POST | /partos                      | Busca por maeId, de e ate ou registra data, criaIds, inseminacaoId e paiConfirmado      |
| POST      | /partos/:id/cancelar         | ADMIN envia motivo. Desfaz o que o parto gravou nas crias                               |

Registro atual. O touro vem do lote e uma dose é baixada na mesma transação.

```http
POST /api/v1/inseminacoes
Idempotency-Key: 99a16fde-5f29-4c69-80a1-14d177c283da

{
  "matrizId": "33c5f255-9024-4088-a4e6-c0f438888f1d",
  "loteId": "fa2c84c1-4296-4137-86b5-baaef5c8192c",
  "origem": "ATUAL",
  "data": "2026-12-10"
}
```

Registro histórico. Não mexe no estoque, e `data` e `touroId` podem ser nulos.

```json
{
  "matrizId": "33c5f255-9024-4088-a4e6-c0f438888f1d",
  "origem": "HISTORICO",
  "data": null,
  "touroId": null,
  "referencia": "Caderno 3, março de 2019"
}
```

A cria só recebe pai quando `paiConfirmado` é verdadeiro e a inseminação tem touro conhecido. O sistema não deduz prenhez nem paternidade. As regras estão em [inseminações e partos](docs/decisoes/inseminacoes-e-partos.md).

## Documentos e relatórios

O manual pede arquivos privados e totais que a equipe possa comparar com as anotações. A tela **Painel** mostra seis totais, cada um com definição, data e um atalho para os registros que o formam. A tela **Relatórios** lista esses registros com filtros e exporta o CSV. Os documentos ficam na ficha do animal e na página do lote.

| Método    | Rota                    | Resultado                                                                                           |
| --------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| GET, POST | /documentos             | ADMIN e OPERADOR listam por animalId ou loteId ou enviam um arquivo. O nome vai em `nome`           |
| GET       | /documentos/:id/arquivo | ADMIN e OPERADOR baixam o original como anexo                                                       |
| GET       | /painel                 | Totais atuais e medições de `de` a `ate`                                                            |
| GET       | /relatorios/:tipo       | Lista paginada, colunas e totais de rebanho, leite, estoque ou reproducao                           |
| GET       | /relatorios/:tipo/csv   | ADMIN exporta todas as linhas do filtro. O total vai em `X-Total-Linhas` e a ação fica na auditoria |

Envio de um documento. O corpo é o próprio arquivo.

```http
POST /api/v1/documentos?animalId=33c5f255-9024-4088-a4e6-c0f438888f1d&nome=laudo.pdf
Content-Type: application/octet-stream

(conteúdo do arquivo)
```

Resposta a um arquivo de outro formato com a extensão trocada, HTTP 400.

```json
{
  "codigo": "CONTEUDO_DIVERGENTE",
  "mensagem": "O conteúdo não corresponde à extensão do arquivo.",
  "campo": "arquivo",
  "requisicaoId": "2f1ab0c5-7a55-4f0e-9f35-0f6f4d1f0f5e"
}
```

Filtros de cada relatório. Um filtro de outro tipo é recusado.

| Tipo       | Filtros                                                                               |
| ---------- | ------------------------------------------------------------------------------------- |
| rebanho    | Os mesmos de `/animais`: busca, situacao, sexo, lactacao, origem e ordenar            |
| leite      | visao (`LANCAMENTOS`, `ANIMAIS` ou `TANQUE`), de, ate, busca e, em `ANIMAIS`, medicao |
| estoque    | touroId, fornecedorId, disponivel e divergente                                        |
| reproducao | de, ate, evento, matrizId e situacao (`validas`, `canceladas` ou `todas`)             |

Os anexos ficam em `.local/arquivos` ou na pasta indicada em `ARQUIVOS_DIR`. Se o projeto estiver em uma pasta sincronizada, como o OneDrive, aponte `ARQUIVOS_DIR` para fora dela. Sem isso, os documentos vão para a nuvem. As definições dos totais estão em [documentos e relatórios](docs/decisoes/documentos-e-relatorios.md).

## Auditoria, cópias e publicação

| Método | Rota       | Resultado                                                                                   |
| ------ | ---------- | ------------------------------------------------------------------------------------------- |
| GET    | /auditoria | ADMIN consulta por entidade, entidadeId, acao, autorId, de, ate e ordenar=recentes\|antigas |

```http
GET /api/v1/auditoria?entidade=animais&acao=CORRECAO&de=2026-12-01&ate=2026-12-28
```

```json
{
  "itens": [
    {
      "id": "0c8f2f7e-4d0c-4c0b-8a86-0d9d1f7a4b11",
      "instante": "2026-12-28T14:05:12.000Z",
      "autorId": "5b0f7a52-0f7e-4a55-9a4f-0a8b8f3f5a10",
      "autor": "Administração",
      "entidade": "animais",
      "entidadeId": "33c5f255-9024-4088-a4e6-c0f438888f1d",
      "acao": "CORRECAO",
      "motivo": "Conferência com o caderno",
      "detalhes": { "antes": { "nome": null }, "depois": { "nome": "Mimosa" } }
    }
  ],
  "total": 1,
  "pagina": 1,
  "limite": 25
}
```

OPERADOR e CONSULTA recebem 403. Uma data final anterior à inicial retorna 400 com `INTERVALO_INVALIDO`. A tela fica em **Usuários → Auditoria**.

| Comando                                    | O que faz                                                             |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `npm run copia:fazer`                      | Copia banco e anexos do mesmo instante e relê o resultado             |
| `npm run copia:verificar -- 26`            | Falha se a última cópia estiver danificada ou tiver mais de 26 horas  |
| `npm run copia:restaurar -- PASTA`         | Restaura em banco e pasta vazios e compara com a cópia                |
| `npm run copia:conferir`                   | Procura saldo diferente do extrato e documentos ausentes ou alterados |
| `npm run publicacao:verificar -- ENDEREÇO` | Testa HTTPS, entrada, painel, saída e sessão encerrada                |

Compile antes com `npm run build`. As cópias usam `pg_dump` e `pg_restore` da versão 18, achados no PATH, em `PG_BIN` ou na pasta padrão do Windows. Elas ficam em `.local/copias` ou em `COPIAS_DIR` e trazem dados pessoais. Se o projeto estiver em uma pasta sincronizada, aponte `COPIAS_DIR` para fora dela.

As decisões e o resultado do ensaio estão em [piloto e recuperação](docs/decisoes/piloto-e-recuperacao.md).

## Sessões e operação

As senhas usam Argon2id. O servidor guarda o resumo do identificador aleatório da sessão. O prazo é de 30 minutos sem requisições autenticadas e de 8 horas desde a entrada. Alterações de perfil, bloqueio e logout invalidam a sessão no servidor. O limite de entrada usa janelas de 15 minutos, com 10 tentativas por conta e 40 por IP da conexão. Ajuste esses valores após observar o uso na fazenda. A aplicação grava autor, instante, entidade, ação e motivo. A tela lembra o e-mail somente quando solicitado.

Em produção, `node dist/api/src/main.js` entrega a API e as telas de `dist/web/browser` pela mesma origem. Coloque um servidor de passagem com HTTPS à frente. O cookie usa `Secure`, `HttpOnly`, `SameSite=Lax` e o prefixo `__Host-`.

| Variável            | Uso em produção                                                                        |
| ------------------- | -------------------------------------------------------------------------------------- |
| `NODE_ENV`          | `production`                                                                           |
| `APP_ORIGIN`        | Endereço publicado, com `https`. Obrigatório                                           |
| `ARQUIVOS_DIR`      | Pasta privada dos anexos. Obrigatória                                                  |
| `COPIAS_DIR`        | Pasta das cópias. Obrigatória para copiar e migrar                                     |
| `PROXIES`           | Servidores de passagem confiáveis. Com um, use `1` para limitar a entrada por aparelho |
| `HOST` e `PORT`     | Endereço de escuta. O padrão é `127.0.0.1:3000`                                        |
| `BANCO_APP_USUARIO` | Papel do banco que recebe o acesso mínimo ao migrar e restaurar                        |

A API recusa iniciar se faltar uma migração. A migração em produção exige uma cópia íntegra de até uma hora.

## Verificação

O [caderno das oito sprints](docs/testes/caderno.md) reúne os 128 cenários, os resultados por código, a cobertura e as pendências de aceite. Há também um [registro histórico dos 24 primeiros casos](docs/testes/s1-s2.md). Para a regressão curta da página 19, execute `npm run test:demonstracao` com as ferramentas do PostgreSQL 18 instaladas.

A migração `0008_lote_retificacao` mantém os lotes existentes ativos. ADMIN pode retirar um lote das opções de inseminação e registrar uma retificação pelo campo `retificaId` sem excluir o resultado anterior. A baixa e a inseminação são confirmadas juntas. Confira a [compatibilidade antes de voltar uma versão](docs/piloto/operacao.md#voltar-à-versão-anterior).

O comando `npm test` compila a API, executa as suítes sem navegador e recusa cobertura abaixo do limite. Cada nível também roda sozinho.

| Comando                     | Pasta em `apps/api/test` | O que executa                                               |
| --------------------------- | ------------------------ | ----------------------------------------------------------- |
| `npm test`                  | As três primeiras        | `test:unit`, `test:integration` e `test:e2e`, com cobertura |
| `npm run test:unit`         | `unit`                   | Regras puras, sem banco                                     |
| `npm run test:integration`  | `integration`            | Módulos com o PostgreSQL real                               |
| `npm run test:e2e`          | `e2e`                    | Fluxos completos da API por HTTPS                           |
| `npm run test:browser`      | `browser`                | Telas e pacote compilado. Execute antes `npm run build:web` |
| `npm run test:retorno`      | `retorno`                | A última versão etiquetada com o banco da atual             |
| `npm run test:demonstracao` | Seleção pelos códigos    | Regressão curta da página 19                                |

Uma suíte nova entra no comando pela pasta em que é criada. As amostras ficam em `fixtures` e o apoio em `helpers`. Dois executores convivem: arquivos `.spec.ts` rodam no Jest e arquivos `.test.ts` no executor do Node. Escreva os testes novos em Jest e migre os antigos quando precisar alterá-los.

A cobertura soma as medições dos dois executores sobre todo o código da API, inclusive `plataforma` e a linha de comando. O limite é de 90% em linhas, instruções e funções e de 85% em ramificações. O teste de navegador fica fora dessa conta. O relatório sai em `coverage/index.html` e `coverage/coverage-summary.json`, e o workflow o publica no artefato `cobertura`.

O Jest usa um certificado temporário em memória e as opções de produção dos cookies, em um servidor HTTPS de loopback. Ele reinicia as contas fictícias e os dados do banco descartável a cada cenário de API. Os casos de tela e instalação limpa têm procedimentos próprios no caderno.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Cada suíte cria e encerra sua própria base em um servidor de teste. Os testes HTTP verificam autenticação, autorização, cookies, origem e CSRF, limite de tentativas, expiração, concorrência, migração repetida e falha da sonda de saúde. O teste de navegador usa o build e captura entrada em computador e celular e uma ficha fictícia em `.local/evidencias`. Para usar o Chrome já instalado, defina `PLAYWRIGHT_CHANNEL=chrome`. O workflow em `.github/workflows/verificar.yml` repete as verificações e disponibiliza as capturas como artefato.

A suíte do rebanho cobre zeros à esquerda, duplicação, edição simultânea, arquivamento e as cargas de 10 e 200 fichas. As suítes de importação e genealogia cobrem arquivos inválidos, confirmações simultâneas, prévia expirada e ciclos com três ou mais gerações. As suítes de produção e sanidade cobrem intervalos, totais, lacunas, duplicidade por dia e correção simultânea. A suíte de estoque disputa a última dose com conexões reais, repete envios e compara o saldo com a soma dos movimentos. A suíte de reprodução derruba a conexão depois da baixa, perde a resposta de um envio e cancela eventos com e sem devolução.

A suíte de documentos envia arquivos disfarçados, grandes, interrompidos e repetidos. A suíte de relatórios compara o painel, a tela e o CSV com contas feitas à mão.

A suíte de operação copia durante lançamentos, restaura em outro banco, danifica cópias de propósito e usa a API com o papel mínimo. Ela precisa do `pg_dump` 18 e avisa quando não o encontra. A suíte de publicação faz parte de `npm run test:browser` e inicia o pacote compilado em modo de produção. No workflow, o trabalho `retorno` ensaia a volta à última etiqueta `v*`. Se ele falhar, o trabalho `piloto`, que constrói e inicia as imagens, não começa.

As contagens informadas pela fazenda dependem de data e categoria confirmadas antes de entrarem em relatórios.
