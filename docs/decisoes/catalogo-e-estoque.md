# Decisões do catálogo e do estoque de doses

## Identidade e papel do touro

O touro usa a mesma tabela dos demais animais. A origem `EXTERNO` o mantém fora da contagem, da listagem do rebanho e do arquivamento. O perfil comercial, com central e código, fica em uma tabela própria ligada à ficha.

Um ancestral ou animal da fazenda já cadastrado recebe o perfil comercial sem uma segunda ficha. A ficha precisa registrar sexo macho, e a correção de sexo de um touro do catálogo é recusada.

O par central e código é único, sem diferenciar maiúsculas. O touro externo pode ser indicado como pai na filiação e exige nome, pois não tem brinco na fazenda.

## Custo por dose

| Situação     | Valor em centavos | Uso                              |
| ------------ | ----------------- | -------------------------------- |
| DESCONHECIDO | nulo              | Ninguém confirmou o preço        |
| INFORMADO    | zero ou mais      | Valor confirmado, inclusive zero |
| DOACAO       | zero              | Doses recebidas sem compra       |

A separação evita que um relatório de custo trate um preço ausente como gratuito.

## Saldo e extrato

O lote nasce com saldo zero. O saldo muda somente junto com um movimento, na mesma transação, e cada movimento guarda o saldo após a operação. O cliente envia quantidade positiva e o servidor define o sinal pelo tipo.

A trava na linha do lote coloca as escritas em fila. Na disputa pela última dose, a segunda operação lê o saldo já atualizado e é recusada.

Movimentos não são editados nem excluídos. Um movimento aceita um único estorno. Um estorno não pode ser estornado, e o caminho é registrar um novo movimento. O estorno de uma entrada é recusado quando as doses já saíram.

Na tela, os totais de entradas e saídas desconsideram o movimento estornado e o próprio estorno. O extrato mostra todos.

## Envio repetido

Movimento, estorno e conferência exigem o cabeçalho `Idempotency-Key`. A chave pertence ao usuário e fica gravada com o resumo do conteúdo e o recibo, na mesma transação da operação. Uma operação recusada não consome a chave.

A tela mantém a chave enquanto o conteúdo for o mesmo. Se a resposta se perder, reenviar devolve o recibo original. Se a pessoa mudar os dados antes de reenviar, o sistema entende uma nova operação. Fechar a página também descarta a chave, e o extrato mostra se o movimento foi gravado.

As chaves ainda não têm prazo de remoção.

## Divergência

Antes de cada baixa, o servidor compara o saldo armazenado com a soma dos movimentos. Se forem diferentes, a baixa é recusada com `SALDO_DIVERGENTE`.

O manual pede contagem física e correção autorizada, sem definir a rota. A API ganhou `POST /lotes/:id/conciliar`, exclusiva do ADMIN. Ela recebe a contagem, registra um ajuste pela diferença em relação ao extrato e iguala o saldo. Se a contagem confirmar o extrato, somente o saldo é realinhado. A auditoria guarda os três valores.

## Perfis

ADMIN e OPERADOR cadastram fornecedores, touros e lotes e registram entradas e saídas. Ajustes, estornos, conferência e correção dos dados do lote exigem ADMIN e motivo. Todos os perfis consultam.

Touro e fornecedor do lote podem ser corrigidos até o primeiro movimento.

## Pendências

- A baixa de uma [inseminação](inseminacoes-e-partos.md) não aceita o estorno avulso. A devolução ocorre no cancelamento do evento.
- O contrato não prevê correção de fornecedor nem do perfil comercial do touro. Um erro de digitação nesses cadastros ainda não tem tela de correção. O nome do touro externo pode ser corrigido na ficha.
- Os anexos do catálogo foram adiados, como o manual permite.

## Organização do módulo

O módulo separa quatro responsabilidades. O controlador trata a entrada e a saída HTTP. Os serviços `lotes`, `movimentacoes` e `conciliacao` abrem a transação, conferem o perfil e chamam as demais partes. `lotes.repository.ts` reúne as consultas e sempre recebe a transação de quem chama. `regras-estoque.ts` contém custo, saldo, estorno e contagem, sem acesso ao banco.

A reprodução usa só `MovimentacoesService`. Assim, a trava do lote, a baixa e a inseminação continuam na mesma transação. Os outros módulos mantêm a organização atual até que uma mudança neles justifique a separação.
