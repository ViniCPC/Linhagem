# Decisões da ficha do animal

## Brinco exclusivo, inclusive após arquivar

A primeira entrega permitia repetir o brinco de uma ficha arquivada. A Sprint 2 segue o manual e reserva o número de forma permanente no rebanho. Um índice único no PostgreSQL garante a regra, inclusive em cadastros simultâneos.

A regra é uma suposição a confirmar com a fazenda. Se os brincos forem reutilizados, modele identificadores com início e fim de vigência antes de importar dados reais.

## Origem

`REBANHO` identifica animais da fazenda e exige brinco. `EXTERNO` atende reprodutores e ancestrais de fora, que podem não ter brinco e ficam fora da listagem e da regra de exclusividade. A API de fichas cria somente animais do rebanho. O cadastro de touros externos está no [catálogo](catalogo-e-estoque.md).

## Lacunas

Nome, sexo, raça e nascimento aceitam nulo, exibido como não informado. A tela sugere a raça holandesa no cadastro e permite trocar. O nascimento desconhecido permanece nulo e o sistema não estima idade.

## Correção, arquivamento e reativação

As três ações são do perfil ADMIN, exigem motivo e a versão lida. A auditoria guarda autor, instante e os valores anteriores. Arquivar altera somente a situação da ficha. Reativar exige digitar o brinco conferido no animal.

Ao recarregar após um conflito, os campos que a pessoa alterou ficam como ela digitou e os demais recebem o valor atual. Assim, a segunda gravação preserva a correção feita pela primeira em outros campos.
