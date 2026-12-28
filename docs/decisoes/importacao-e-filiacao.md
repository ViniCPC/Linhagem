# Decisões da importação e da filiação

## A importação só cria fichas

Uma linha com brinco já cadastrado é erro, inclusive quando a ficha está arquivada. A correção de uma ficha existente continua no fluxo de edição, com versão e motivo.

A prévia fica guardada por usuário, com o resumo SHA-256 do arquivo, e vale por uma hora. Na confirmação, o servidor valida tudo de novo, porque o rebanho pode ter mudado. Prévias não confirmadas são removidas sete dias após expirar. Os recibos permanecem.

A trava no registro de importação faz a segunda confirmação esperar e receber o recibo da primeira.

## Arquivo

O leitor aceita aspas e quebras de linha dentro de campos. O número da linha é o do arquivo original. Um arquivo fora de UTF-8 é recusado, pois acentos trocados passariam despercebidos. Raça é uma coluna opcional e, quando ausente, fica não informada.

## Filiação declarada

Pai e mãe apontam para fichas cadastradas e guardam a fonte e o instante do registro. Um vínculo ausente é desconhecido. A alteração é do perfil ADMIN, pois também substitui e remove vínculos.

Todas as alterações de filiação usam a mesma trava transacional. Ela impede que duas edições simultâneas, válidas em separado, fechem um ciclo. A verificação percorre toda a ascendência.

O manual não pede, mas o sistema também recusa pai fêmea, mãe macho e pais nascidos na mesma data ou depois da cria. A regra só vale para dados conhecidos e também é aplicada ao corrigir sexo ou nascimento.

## Pendências

O cadastro de touros externos está previsto para a Sprint 5. Até lá, só é possível indicar como pai um animal que já tenha ficha. XLSX e filiação em lote foram adiados, como o manual permite.
