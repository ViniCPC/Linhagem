# Decisões de lactação, leite e saúde

## Períodos de lactação

O fim é exclusivo. Uma restrição de exclusão do PostgreSQL impede períodos sobrepostos e duas lactações abertas, inclusive em gravações simultâneas. Ela usa a extensão `btree_gist`, que acompanha o PostgreSQL. O Drizzle não descreve esse tipo de restrição, então ela foi escrita à mão na migração `0003_producao_sanidade.sql`. Preserve o trecho ao gerar novas migrações.

## Lactação sem início conhecido

A notícia de que o animal está em lactação fica em `lactacoes_pendentes`, com data e fonte, e nunca vira um período. A lista do rebanho mostra a quantidade pendente ao lado da documentada e permite filtrar as fichas a revisar. Um período que inclui hoje resolve a pendência, mesmo com fim amanhã, porque o fim já está fora do período. Um período que terminou até hoje não resolve. O servidor usa a mesma regra para abrir, corrigir e marcar pendências.

## Leite individual e tanque

São tabelas e consultas separadas. Nenhum total soma os dois e o tanque não é dividido entre os animais. Os litros usam tipo decimal no banco e texto na API. A tela converte a vírgula e arredonda somente na exibição.

A API não exige que o leite esteja dentro de um período de lactação, pois o início pode ainda estar pendente.

## Ocorrências

O tipo separa a observação do diagnóstico registrado por profissional. A categoria é texto livre até a fazenda confirmar uma lista. O sistema não interpreta o texto nem sugere tratamento.

## Correções

Leite, tanque e ocorrências são corrigidos pelo ADMIN, com versão e motivo. O registro mostra os valores anteriores. O OPERADOR pode fechar uma lactação aberta, pois isso faz parte da rotina.

Além do valor, a data do leite e do tanque pode ser corrigida. O manual cita só o valor, mas um total lançado no dia errado ficaria sem conserto.

O sistema também recusa leite ou lactação em ficha de macho, registros anteriores ao nascimento e novos registros em ficha arquivada.

## Pendências

- Um total lançado no animal errado não pode ser anulado. A conferência do animal antes de gravar reduz o risco. Zerar o valor seria incorreto, pois zero significa medido.
- Gráficos e lançamento em massa foram adiados, como o manual permite.
- A fazenda precisa confirmar se a produção é individual ou só do tanque.
