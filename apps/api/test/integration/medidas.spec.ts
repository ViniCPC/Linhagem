import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { sql } from 'drizzle-orm';
import { totaisDeLeite } from '../../src/modulos/producao/medicoes.service';
import { incluiDia, periodoIncluiData } from '../../src/modulos/rebanho/lancamentos';
import { prepararBase } from '../helpers/base';

// Exercita somente as expressões SQL usadas pelo domínio, sem servidor HTTP nem tabelas de negócio.
let base: Awaited<ReturnType<typeof prepararBase>>;
beforeAll(async () => {
  base = await prepararBase();
});
afterAll(async () => {
  await base?.fechar();
});
test('S4-01 P0 | primeiro dia inclusive e fim exclusivo', async () => {
  const inicio = sql`date '2026-01-01'`,
    fim = sql`date '2026-01-10'`;
  const [linha] = await base.banco.db
    .select({
      inicio: incluiDia(inicio, fim, '2026-01-01'),
      ultimo: incluiDia(inicio, fim, '2026-01-09'),
      fim: incluiDia(inicio, fim, '2026-01-10'),
    })
    .from(sql`(values(1)) as exemplo(n)`);
  expect(linha).toEqual({ inicio: true, ultimo: true, fim: false });
});
test.each([
  ['2026-01-01', '2026-01-10', '2025-12-31', false],
  ['2026-01-01', '2026-01-10', '2026-01-01', true],
  ['2026-01-01', '2026-01-10', '2026-01-09', true],
  ['2026-01-01', '2026-01-10', '2026-01-10', false],
  ['2026-01-01', null, '2026-12-29', true],
  ['2026-10-01', '2026-12-30', '2026-12-29', true],
])('período de %s a %s inclui %s: %s, no código e na consulta', async (inicio, fim, dia, esperado) => {
  expect(periodoIncluiData(inicio, fim, dia)).toBe(esperado);
  const [linha] = await base.banco.db
    .select({ inclui: incluiDia(sql`${inicio}::date`, sql`${fim}::date`, dia) })
    .from(sql`(values(1)) as exemplo(n)`);
  expect(linha.inclui).toBe(esperado);
});
const somar = async (valores: string[]) => {
  const [r] = await base.banco.db.select(totaisDeLeite(sql`litros`)).from(
    sql`(values ${sql.join(
      valores.map((v) => sql`(${v}::numeric(8,2))`),
      sql`, `,
    )}) as medidos(litros)`,
  );
  return r;
};
test('S4-09 P0 | lacuna não entra no denominador', async () => {
  expect(await somar(['25.50', '27.00'])).toEqual({
    diasMedidos: 2,
    totalLitros: '52.50',
    mediaLitros: '26.25',
  });
});
test('S4-10 P0 | zero conta como dia medido', async () => {
  expect(await somar(['25.50', '0', '27.00'])).toEqual({
    diasMedidos: 3,
    totalLitros: '52.50',
    mediaLitros: '17.5',
  });
});
