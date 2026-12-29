import { HttpErrorResponse } from '@angular/common/http';
/** Indica se a API recusou o pedido. Sem isso, não se sabe se ele foi gravado. */
export const respondeu = (erro: unknown) =>
  erro instanceof HttpErrorResponse && typeof erro.error?.codigo === 'string';
export const semResposta =
  'A confirmação não chegou. Envie de novo sem mudar os dados. A operação não será gravada duas vezes.';
/**
 * Chave de idempotência de um formulário. O mesmo conteúdo reaproveita a chave, então repetir
 * um envio sem resposta não grava outro movimento.
 */
export class Intencao {
  private chave = '';
  private conteudo = '';
  cabecalho(conteudo: unknown) {
    const texto = JSON.stringify(conteudo);
    if (!this.chave || texto !== this.conteudo) {
      this.chave = crypto.randomUUID();
      this.conteudo = texto;
    }
    return { 'Idempotency-Key': this.chave };
  }
  /** Encerra a intenção gravada. O próximo envio igual será um novo movimento. */
  concluir() {
    this.chave = '';
  }
}
