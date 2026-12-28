export const fusoFazenda = 'America/Sao_Paulo';
const civil = new Intl.DateTimeFormat('en-CA', {
  timeZone: fusoFazenda,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** Data civil na fazenda, em AAAA-MM-DD. */
export const dataNaFazenda = (instante = new Date()) => civil.format(instante);
/** Soma dias a uma data civil, sem depender de fuso. */
export function somarDias(data: string, dias: number) {
  const d = new Date(data + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
