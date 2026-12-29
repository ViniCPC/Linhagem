# Decisões de inseminações e partos

## Atual e histórico

| Origem    | Exige                           | Aceita vazio | Estoque                |
| --------- | ------------------------------- | ------------ | ---------------------- |
| ATUAL     | Matriz, data e lote com dose    | Nada         | Baixa uma dose do lote |
| HISTORICO | Matriz e uma referência à fonte | Data e touro | Nunca baixa dose       |

No registro atual, o servidor lê o touro do lote e recusa um touro enviado pelo cliente. No histórico, uma data desconhecida fica nula. A referência pode guardar o que se sabe, como "março de 2019". Inventar um dia para completar o campo criaria um dado falso.

A matriz precisa ser do rebanho, estar ativa e não estar registrada como macho. O sexo não informado é aceito, como nos registros de leite.

## Uma transação

A chave, o evento, a baixa, a auditoria e o recibo são gravados juntos. A inseminação chama o serviço de estoque com a transação que já abriu. Uma queda em qualquer ponto desfaz tudo e libera a chave para o reenvio.

O lote é travado antes da gravação do evento. Gravar um registro que aponta para o lote já o trava de forma leve. Na ordem inversa, duas inseminações simultâneas ficariam uma esperando a outra. O teste de disputa encontrou esse caso.

O teste de queda encerra a conexão no banco depois da baixa. Ele mostrou que uma conexão perdida em uso encerraria a API, e a conexão ganhou um ouvinte para esse erro.

Cada lançamento usa uma dose. Se a fazenda usar outra unidade, a mudança precisa alcançar também o extrato.

## Cancelamento

O ADMIN informa o motivo e decide sobre a dose. O sistema não sugere uma resposta.

- **Dose usada:** o evento é cancelado e o saldo não muda.
- **Dose não usada:** o evento é cancelado e um estorno devolve a dose ao lote.
- **Registro histórico:** não há decisão, pois não houve baixa.

Quando a matriz foi trocada e a aplicação correta será lançada em seguida, a dose deve ser devolvida. O novo lançamento fará a baixa. Marcar como usada e lançar de novo descontaria duas doses.

Uma inseminação ligada a um parto válido não pode ser cancelada. O parto precisa ser cancelado antes.

## Resultados

Os valores são PRENHE, VAZIA, INCONCLUSIVO e OUTRO, com data e responsável. OUTRO exige descrição. Um novo resultado não substitui os anteriores, e todos aparecem. O sistema não deduz a situação da matriz a partir do último lançamento.

## Partos e filiação

O parto associa até seis fichas já cadastradas, ou nenhuma. A mãe precisa ser a matriz da inseminação informada.

Ao associar uma cria, o parto grava a mãe e, se faltar, o nascimento. Mãe, pai ou nascimento diferentes dos já registrados são recusados. Todas as regras da filiação valem, inclusive a de ciclos.

Ligar o parto a uma inseminação não define o pai. O campo `paiConfirmado` registra que a equipe confirmou a paternidade e exige um touro conhecido. Só então a cria recebe o pai.

Enquanto o parto valer, a mãe e o nascimento da cria não mudam pela ficha.

## Cancelamento de parto

O contrato não prevê essa rota. Sem ela, um parto lançado na mãe errada ficaria para sempre na ficha e prenderia a filiação das crias. A API ganhou `POST /partos/:id/cancelar`, exclusiva do ADMIN e com motivo. O cancelamento desfaz somente o que o parto gravou nas crias.

## Histórico da ficha

`GET /animais/:id/historico` passou a reunir mudanças da ficha, lactações, ocorrências, inseminações, resultados e partos. A ordem é a data do fato, do mais recente ao mais antigo, com desempate pelo id. Mudanças da ficha no mesmo dia seguem a hora. Fatos sem data ficam no fim. Cada item traz `origem`.

O leite diário não entra, pois ocuparia quase todas as páginas. Ele continua na aba Produção.

## Pendências

- O manual cita um protocolo na página 27, que não estava no material recebido. A sequência seguiu a descrição da Sprint 6.
- Confirme com a fazenda a unidade de uma dose por aplicação e os nomes usados para os resultados.
- A cria precisa ter ficha antes do parto. Cadastrar as duas coisas na mesma tela pode entrar depois.
- O calendário visual e a associação automática de documentos foram adiados, como o manual permite.
