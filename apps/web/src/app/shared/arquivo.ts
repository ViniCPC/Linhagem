import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
/** Baixa um arquivo pela API, com a sessão atual, e entrega ao navegador para salvar. */
export async function baixar(
  http: HttpClient,
  rota: string,
  nome: string,
  params: Record<string, string> = {},
) {
  const resposta = await firstValueFrom(
    http.get(rota, { params, responseType: 'blob', observe: 'response' }),
  ).catch(async (erro: unknown) => {
    // Quando se pede um arquivo, a mensagem de erro também chega como arquivo.
    if (!(erro instanceof HttpErrorResponse) || !(erro.error instanceof Blob)) throw erro;
    const { status, statusText, headers } = erro;
    const error = await erro.error
      .text()
      .then(JSON.parse)
      .catch(() => null);
    throw new HttpErrorResponse({ status, statusText, headers, error, url: erro.url ?? undefined });
  });
  const endereco = URL.createObjectURL(resposta.body!);
  const elo = document.createElement('a');
  elo.href = endereco;
  elo.download = nome;
  elo.click();
  setTimeout(() => URL.revokeObjectURL(endereco), 10000);
  return resposta.headers;
}
