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
