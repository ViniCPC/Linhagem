import type { Coluna, TipoColuna } from './definicoes';

export type Linha = Record<string, string | number | null>;
// Planilhas executam textos que começam com estes sinais, mesmo depois de espaços.
const formula = /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/;
const formatar: Record<TipoColuna, (valor: string | number) => string> = {
  TEXTO: (v) => (formula.test(String(v)) ? "'" + v : String(v)),
  DATA: String,
  NUMERO: String,
  LITROS: (v) => String(v).replace('.', ','),
  CENTAVOS: (v) => (Number(v) / 100).toFixed(2).replace('.', ','),
};
const celula = (texto: string) =>
  /[;"\r\n]|^\s|\s$/.test(texto) ? '"' + texto.replaceAll('"', '""') + '"' : texto;

/** Ponto e vírgula, UTF-8 com marca de ordem e vírgula decimal, como as planilhas em português leem. */
export function escreverCsv(colunas: Coluna[], linhas: Linha[]) {
  const registros = [
    colunas.map((c) => celula(c.titulo)),
    ...linhas.map((linha) =>
      colunas.map(({ campo, tipo }) => {
        const valor = linha[campo];
        return valor === null || valor === undefined ? '' : celula(formatar[tipo](valor));
      }),
    ),
  ];
  return '\uFEFF' + registros.map((r) => r.join(';') + '\r\n').join('');
}
