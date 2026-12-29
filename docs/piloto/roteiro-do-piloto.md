# Roteiro do piloto

**Situação em 28/12/2026:** a validação de campo está em aberto. A versão 0.9.0 não está liberada para uso diário. O que existe até aqui é um ensaio local com dados fictícios.

## Antes do primeiro dia

- [ ] A pessoa responsável autorizou a amostra e escolheu os animais e lotes.
- [ ] O servidor está instalado e a [verificação da publicação](operacao.md#instalar) passou.
- [ ] Uma cópia foi restaurada em ambiente separado.
- [ ] Cada pessoa tem conta própria, com o menor perfil que serve.
- [ ] O caderno ou a planilha de hoje continua sendo a fonte principal.
- [ ] Todos sabem a quem avisar e quando parar.

Confirme também com a fazenda:

- se um brinco pode ser reutilizado em outro animal;
- se o leite é medido por animal, no tanque ou dos dois modos;
- se cada aplicação usa sempre uma dose;
- quais nomes a equipe usa para os resultados de inseminação.

## Tarefas de quem lança

Entregue a tarefa escrita e observe sem ajudar. Anote o tempo e onde a pessoa parou.

| Tarefa                                                          | Sem ajuda? | Tempo | Dúvida |
| --------------------------------------------------------------- | ---------- | ----- | ------ |
| Entrar no sistema pelo celular                                  |            |       |        |
| Achar a ficha pelo brinco                                       |            |       |        |
| Registrar o evento combinado, como leite do dia ou ocorrência   |            |       |        |
| Conferir se o registro foi salvo                                |            |       |        |
| Explicar como pedir a correção de um erro, usando o botão Ajuda |            |       |        |
| Dizer o que faria se a conexão caísse no meio do envio          |            |       |        |
| Sair do sistema                                                 |            |       |        |

Um administrador recebe o pedido, corrige com motivo e mostra o valor antigo no histórico.

## Dúvidas e falhas

| Data | Função da pessoa | Aparelho | Tela | O que esperava | O que aconteceu | Classe |
| ---- | ---------------- | -------- | ---- | -------------- | --------------- | ------ |
|      |                  |          |      |                |                 |        |

- **Bloqueadora:** perda, duplicação, acesso indevido, saldo divergente ou tarefa essencial impossível. Interrompe o piloto.
- **Importante:** a tarefa sai, mas com ajuda ou risco de erro. Corrija antes de ampliar o uso.
- **Visual:** incomoda sem alterar dados. Registre e priorize.

As medidas para cada caso estão em [quando algo falha](operacao.md#quando-algo-falha).

## Conciliação

Compare ao fim de cada semana, com a equipe presente. Conte as doses no botijão, sem olhar o sistema antes.

| Item                            | Fonte original | Sistema | Diferença | Causa e correção |
| ------------------------------- | -------------- | ------- | --------- | ---------------- |
| Animais ativos da amostra       |                |         |           |                  |
| Fêmeas em lactação              |                |         |           |                  |
| Litros por animal no período    |                |         |           |                  |
| Litros no tanque no período     |                |         |           |                  |
| Doses por lote, contagem física |                |         |           |                  |
| Inseminações e partos           |                |         |           |                  |
| Documentos abertos              |                |         |           |                  |

Os relatórios têm os mesmos números do painel e saem em CSV pela conta de administrador.

## Treinamento do responsável

- [ ] Criou uma conta, mudou o perfil e bloqueou o acesso.
- [ ] Consultou a auditoria de um registro corrigido.
- [ ] Encontrou o resultado da última cópia e sabe o que fazer quando ela falha.
- [ ] Restaurou uma cópia em ambiente separado, seguindo só o roteiro.
- [ ] Sabe parar a aplicação e retomar a rotina anterior.
- [ ] Sabe onde estão os segredos e a segunda via das cópias.

## Restaurações

| Data       | Versão | Dados                                            | Duração                        | Onde                          | Quem validou                        |
| ---------- | ------ | ------------------------------------------------ | ------------------------------ | ----------------------------- | ----------------------------------- |
| 28/12/2026 | 0.8.0  | Fictícios. 202 fichas, 1 anexo de 3 MB e 7 doses | 1,1 s, sem o tempo de instalar | Computador de desenvolvimento | Ensaio automático. Falta uma pessoa |
|            |        |                                                  |                                |                               |                                     |

## Pendências conhecidas

- Um lançamento de leite feito no animal errado aceita correção de data e litros, mas não pode ser anulado nem movido.
- Fornecedores e touros não têm tela de correção.
- Um documento anexado por engano não pode ser removido.
- Uma cria precisa de ficha antes do registro do parto.
- O sistema não funciona sem conexão.

## Decisão

Liberar exige conciliação aceita, restauração validada por uma pessoa e nenhuma falha bloqueadora aberta.

| Campo              | Registro          |
| ------------------ | ----------------- |
| Decisão            | ☐ Liberar ☐ Adiar |
| Pessoa responsável |                   |
| Data               |                   |
| Motivo             |                   |
| Pendências aceitas |                   |
| Próxima revisão    |                   |
