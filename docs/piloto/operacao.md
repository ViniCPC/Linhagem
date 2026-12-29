# Operação do piloto

Para a pessoa responsável pelo servidor, pelas contas e pelas cópias. Os comandos supõem um servidor Linux com Docker Compose 2.24 ou mais novo, dentro da pasta do projeto.

O workflow constrói as imagens deste roteiro a cada envio ao GitHub, migra, inicia com HTTPS, copia e confere. A primeira execução passou em 29/12/2026. Nenhum servidor da fazenda foi instalado ainda. Faça a primeira instalação com dados fictícios.

O manual pede que a recuperação siga a página 29, que não chegou a este projeto. Compare este roteiro com ela antes do piloto.

## Onde instalar

A fazenda decide depois de testar a conexão nos lugares em que as pessoas lançam.

| Situação                                   | Servidor                                      | Certificado                                                          |
| ------------------------------------------ | --------------------------------------------- | -------------------------------------------------------------------- |
| Internet estável no curral e no escritório | Hospedado, com domínio próprio                | Público e automático. Deixe `TLS` vazio                              |
| Internet ruim, rede local boa              | Computador na fazenda, ligado sem interrupção | Interno. Use `TLS=tls internal` e instale a autoridade nos aparelhos |
| As duas ruins                              | Resolva a rede local primeiro                 | O sistema não funciona sem conexão                                   |

Com certificado interno, copie a autoridade e instale em cada celular e computador do piloto.

```sh
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt autoridade.crt
```

## Ambientes separados

| Ambiente        | Arquivo                      | Segredos        | Dados                            |
| --------------- | ---------------------------- | --------------- | -------------------------------- |
| Desenvolvimento | `infra/compose.yaml`         | `.env`          | Fictícios                        |
| Teste           | `banco-teste`, bases avulsas | `.env`          | Criados e removidos a cada suíte |
| Piloto          | `infra/piloto/compose.yaml`  | `.env.piloto`   | Amostra autorizada               |
| Restauração     | O mesmo, com outro nome      | `.env.restauro` | Cópia do piloto, por tempo curto |

O Git ignora os arquivos de segredos. Guarde uma via deles fora do servidor.

## Instalar

1. Copie `infra/piloto/exemplo.env` para `.env.piloto`, preencha e restrinja a leitura.
2. Crie a pasta das cópias fora do projeto.
3. Construa as imagens, crie a estrutura e o primeiro administrador e inicie.

```sh
cp infra/piloto/exemplo.env .env.piloto && chmod 600 .env.piloto
sudo install -d -o 1000 -g 1000 -m 700 /srv/linhagem/copias
export COMPOSE_FILE=infra/piloto/compose.yaml COMPOSE_ENV_FILES=.env.piloto
docker compose --profile operacao build
docker compose run --rm operacao dist/api/src/cli/migrar.js
docker compose run --rm operacao dist/api/src/cli/admin.js
docker compose up -d --wait
```

De outro computador com o projeto compilado, confira a publicação. O comando pede uma conta do piloto, entra, consulta o painel, sai e tenta usar a sessão encerrada. Com certificado interno, defina antes `NODE_EXTRA_CA_CERTS=autoridade.crt`.

```sh
npm run publicacao:verificar -- https://endereco-do-piloto
```

## Publicar uma versão nova

A versão fica em `package.json`, na etiqueta da imagem, no rodapé das telas e em cada cópia. Use o mesmo número em `VERSAO`.

1. Avise a equipe. O sistema fica fora do ar durante os passos 3 a 5.
2. Atualize o projeto e `VERSAO`. Construa com `docker compose --profile operacao build`. A imagem anterior continua no servidor.
3. Pare a aplicação, para que nenhum lançamento fique fora da cópia, e copie.
4. Migre. Sem uma cópia íntegra de até uma hora, feita com a estrutura atual, o comando recusa.
5. Inicie e confira a publicação.
6. Marque o commit publicado com a etiqueta da versão, como abaixo.

```sh
docker compose stop app
docker compose run --rm operacao dist/api/src/cli/copia.js fazer
docker compose run --rm operacao dist/api/src/cli/migrar.js
docker compose up -d --wait
```

Execute a etiqueta no computador de desenvolvimento, com o número que foi publicado. É a partir dela que o ensaio de retorno encontra a versão anterior.

```sh
git tag -a v0.9.0 -m "Versão 0.9.0" && git push origin v0.9.0
```

A API não inicia se faltar uma migração. Duas migrações simultâneas esperam uma pela outra, e repetir o comando não altera nada.

## Voltar à versão anterior

Volte apenas o aplicativo quando a versão anterior aceitar a estrutura atual. Troque `VERSAO` pelo número anterior e execute `docker compose up -d --wait app`. Não execute a migração da versão anterior.

Até a 0.8.0 as imagens se chamavam `caderno-rural` e `caderno-rural-operacao`. Para voltar a ela, crie antes o nome novo com `docker tag caderno-rural:0.8.0 linhagem:0.8.0`.

| Aplicativo          | Última migração própria   | Aceita também                                     |
| ------------------- | ------------------------- | ------------------------------------------------- |
| 0.9.0               | `0008_lote_retificacao`   | Nenhuma outra até agora                           |
| 0.8.0, `8623da6`    | `0007_auditoria_por_data` | `0008` apenas sem lotes inativos nem retificações |
| Sprint 7, `68d54fd` | `0006_documentos`         | `0007`, com leitura e gravação ensaiadas          |

Antes de retornar de `0008` para `8623da6`, pause as escritas e confira o resultado da consulta na cópia de ensaio. Se qualquer contagem for positiva, interrompa a troca. A versão anterior permitiria consumir lotes inativos e exibiria as retificações sem indicar qual resultado corrigem.

```sql
select (select count(*) from lotes where not ativo) as inativos,
       (select count(*) from resultados_inseminacao where retifica_id is not null) as retificacoes;
```

Mesmo com ambas as contagens em zero, confira o esquema, a saúde, o login, o histórico e o extrato antes de retomar as escritas. A [medição da candidata](../testes/caderno.md) cobre o serviço da API em ambiente de teste. Acrescente uma linha a cada versão, depois de ensaiar o retorno.

O ensaio é o comando `npm run test:retorno`. Ele prepara em `.local/versao-anterior` a última etiqueta `v*` antes do commit atual, inicia essa API sobre o banco já migrado e confere saúde, login, histórico e extrato. Para ensaiar outra versão, defina `VERSAO_ANTERIOR`. O workflow repete o ensaio a cada envio, e o trabalho `piloto` só começa se ele passar. Sem etiqueta no GitHub, o workflow avisa e pula o ensaio.

Se a versão anterior não aceitar a estrutura, será preciso restaurar o banco. Tudo o que entrou depois da cópia fica fora dela. Preserve assim:

1. Pare a aplicação e faça uma cópia do estado atual, mesmo com defeito.
2. Restaure a cópia anterior em um ambiente separado, como na seção seguinte.
3. Na instalação com defeito, abra **Usuários → Auditoria** a partir da data da cópia. Cada item traz autor, instante, motivo e valores.
4. Relance esses itens na instalação restaurada, conferindo com as anotações da equipe.
5. Concilie fichas, estoque e documentos. Só então troque o endereço para a instalação restaurada.
6. Guarde a instalação antiga até a pessoa responsável aceitar o resultado. `docker compose down` preserva os volumes. A opção `-v` os apaga.

## Cópias

Uma cópia reúne o banco e os anexos do mesmo instante, com um resumo de cada tabela e arquivo. Sessões não entram. O comando relê tudo antes de concluir e mantém as 14 mais novas, ou o número em `COPIAS_MANTER`.

Agende a cópia de madrugada e a verificação de manhã. A verificação falha se a última cópia tiver mais de 26 horas ou estiver danificada. Preencha `MAILTO` com quem vai agir.

```cron
MAILTO=
COMPOSE_FILE=infra/piloto/compose.yaml
COMPOSE_ENV_FILES=.env.piloto
15 2 * * * cd /srv/linhagem/projeto && docker compose --progress quiet run --rm -T operacao dist/api/src/cli/copia.js fazer >> /srv/linhagem/copia.log
0 7 * * * cd /srv/linhagem/projeto && docker compose --progress quiet run --rm -T operacao dist/api/src/cli/copia.js verificar 26 > /dev/null
```

Uma cópia no mesmo servidor não protege contra a perda dele. Leve uma por dia para outro equipamento, cifrada, e guarde a chave em outro lugar. As cópias trazem dados pessoais, documentos e resumos de senhas, e não são cifradas pelo comando.

Sem Docker, os comandos equivalentes são `npm run copia:fazer`, `copia:verificar`, `copia:restaurar` e `copia:conferir`. No Windows, agende pelo Agendador de Tarefas.

## Restaurar em ambiente separado

A restauração só aceita banco e pasta de anexos vazios. Ela compara cada tabela com a cópia e confere os arquivos.

1. Copie `.env.piloto` para `.env.restauro`. Troque as senhas e use `APP_ORIGIN=https://localhost:8443`, `SITE=localhost`, `TLS=tls internal`, `PORTA_HTTP=8080` e `PORTA_HTTPS=8443`.
2. Restaure e inicie com outro nome de projeto. O nome cria banco, anexos e rede próprios.

```sh
export COMPOSE_ENV_FILES=.env.restauro
docker compose -p rebanho-restauro run --rm operacao dist/api/src/cli/copia.js restaurar /copias/AAAA-MM-DDTHHMMSSZ
docker compose -p rebanho-restauro run --rm operacao dist/api/src/cli/copia.js conferir
docker compose -p rebanho-restauro up -d --wait
```

3. Entre de novo. As sessões antigas não valem, e as senhas são as da data da cópia.
4. Encontre o animal de teste, compare as datas do histórico, abra o anexo e confira o extrato e os totais do painel.
5. Anote versão, data, duração e quem validou em [roteiro do piloto](roteiro-do-piloto.md#restaurações).
6. Encerre com `docker compose -p rebanho-restauro down -v`. Confira o nome antes, pois o comando apaga os volumes desse projeto. Volte `COMPOSE_ENV_FILES` para `.env.piloto`.

Repita uma vez por mês e antes de cada versão que altere a estrutura.

## Quando algo falha

| Situação                                            | O que fazer                                                                                                                                                |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dado perdido, duplicado ou visto por quem não podia | Pare a aplicação com `docker compose stop app`. Faça uma cópia do estado atual e guarde `docker compose logs`. Corrija, repita os testes e só então libere |
| Tarefa essencial indisponível                       | Volte à rotina anterior e anote cada evento com data e hora. Lance e concilie depois                                                                       |
| Problema visual, sem perda                          | Registre exemplo, aparelho e prioridade                                                                                                                    |

`docker compose stop app` interrompe leituras e escritas. Não existe um modo que suspenda só uma tela.

Para suspeita de acesso indevido, bloqueie a conta em **Usuários**. As sessões dela caem na hora.
