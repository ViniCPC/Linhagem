import { sql } from 'drizzle-orm';
export const fusoFazenda = 'America/Sao_Paulo';
const civil = new Intl.DateTimeFormat('en-CA', {
  timeZone: fusoFazenda,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** Data civil na fazenda, em AAAA-MM-DD. */
export const dataNaFazenda = (instante = new Date()) => civil.format(instante);
/** Instante em que o dia começa na fazenda, para comparar com colunas de instante. */
export const inicioDoDia = (data: string) => sql`(${data}::date::timestamp at time zone ${fusoFazenda})`;
/** Soma dias a uma data civil, sem depender de fuso. */
export function somarDias(data: string, dias: number) {
  const d = new Date(data + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
