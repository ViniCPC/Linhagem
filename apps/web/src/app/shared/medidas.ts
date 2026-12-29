const civil = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'America/Sao_Paulo',
});
const instante = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Data civil na fazenda, em AAAA-MM-DD. */
export const hoje = () => civil.format(new Date());
export function somarDias(data: string, dias: number) {
  const d = new Date(data + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
export const formatarDia = (data: string) => data.split('-').reverse().join('/');
export const formatarInstante = (valor: string) => instante.format(new Date(valor));
/** Arredonda apenas para exibição. O valor da API permanece em texto decimal. */
export const formatarLitros = (litros: string) => decimal.format(Number(litros)) + ' L';
/** Converte a vírgula da tela para o formato da API. Nulo indica valor inválido. */
export function lerLitros(texto: string, inteiros: number) {
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  if (!m || m[1].length > inteiros) return null;
  return m[2] ? `${m[1]}.${m[2]}` : m[1];
}
export interface Correcao<T> {
  instante: string;
  autor: string | null;
  motivo: string;
  antes: T;
}
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const inteiro = new Intl.NumberFormat('pt-BR');
export const formatarCentavos = (centavos: number) => reais.format(centavos / 100);
/** Converte o valor em reais digitado para centavos inteiros. Nulo indica valor inválido. */
export function lerCentavos(texto: string) {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
export const formatarInteiro = (n: number) => inteiro.format(n);
export const formatarTamanho = (bytes: number) =>
  bytes < 1048576
    ? `${inteiro.format(Math.max(1, Math.round(bytes / 1024)))} KB`
    : `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB`;
export const formatarDoses = (n: number) => `${inteiro.format(n)} ${n === 1 ? 'dose' : 'doses'}`;
/** Doses inteiras. Nulo indica valor inválido. */
export const lerDoses = (texto: string) =>
  /^\d{1,6}$/.test(texto.trim()) ? Number(texto.trim()) : null;
