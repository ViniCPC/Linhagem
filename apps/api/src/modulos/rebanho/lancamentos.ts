import { and, count, eq, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { falha } from '../../plataforma/http';
import {
  animais,
  inseminacoes,
  lactacoes,
  lactacoesPendentes,
  ocorrencias,
  partos,
  partosCrias,
  producoes,
  touros,
} from '../../plataforma/schema';
import { dataNaFazenda } from '../../plataforma/tempo';

/**
 * Regra única para saber se um período inclui um dia. O fim já está fora do período.
 * Um período com fim amanhã inclui hoje. `incluiDia` é a mesma regra para as consultas.
 */
export const periodoIncluiData = (inicio: string, fim: string | null, dia: string) =>
  inicio <= dia && (fim === null || fim > dia);
export function incluiDia(inicio: SQLWrapper, fim: SQLWrapper, dia: string) {
  return sql<boolean>`${inicio} <= ${dia} and (${fim} is null or ${fim} > ${dia})`;
}
function periodoDeHoje(campo: SQL) {
  const hoje = dataNaFazenda();
  return sql`select ${campo} from ${lactacoes} where ${lactacoes.animalId} = ${animais.id}
    and ${incluiDia(lactacoes.inicio, lactacoes.fim, hoje)}`;
}
/** Animal com período documentado que inclui o dia de hoje. */
export const emLactacao = () => sql`exists (${periodoDeHoje(sql`1`)})`;
/** Início desse período. A restrição de sobreposição garante no máximo um. */
export const inicioDaLactacao = () => sql`(${periodoDeHoje(sql`${lactacoes.inicio}`)})`;
export const comPendencia = sql`exists (select 1 from ${lactacoesPendentes}
  where ${lactacoesPendentes.animalId} = ${animais.id} and ${lactacoesPendentes.resolvidaEm} is null)`;

/** Impede que uma correção de sexo ou nascimento contradiga registros existentes. */
export async function conferirLancamentos(tx: Transacao, ficha: typeof animais.$inferSelect) {
  const primeira = (tabela: typeof producoes | typeof ocorrencias) =>
    tx
      .select({ data: sql<string | null>`min(${tabela.data})::text` })
      .from(tabela)
      .where(eq(tabela.animalId, ficha.id));
  const [[leite], [saude], [periodo], [pendente], [cobertura], [parto]] = [
    await primeira(producoes),
    await primeira(ocorrencias),
    await tx
      .select({ data: sql<string | null>`min(${lactacoes.inicio})::text` })
      .from(lactacoes)
      .where(eq(lactacoes.animalId, ficha.id)),
    await tx
      .select({ data: sql<string | null>`min(${lactacoesPendentes.informadaEm})::text` })
      .from(lactacoesPendentes)
      .where(
        sql`${lactacoesPendentes.animalId} = ${ficha.id} and ${lactacoesPendentes.resolvidaEm} is null`,
      ),
    await tx
      .select({ data: sql<string | null>`min(${inseminacoes.data})::text`, total: count() })
      .from(inseminacoes)
      .where(and(eq(inseminacoes.matrizId, ficha.id), isNull(inseminacoes.canceladaEm))),
    await tx
      .select({ data: sql<string | null>`min(${partos.data})::text` })
      .from(partos)
      .where(and(eq(partos.maeId, ficha.id), isNull(partos.canceladoEm))),
  ];
  if (ficha.sexo === 'M' && (leite.data || periodo.data || pendente.data))
    throw falha(409, 'REGISTRO_INCOERENTE', 'Há registros de leite ou lactação nesta ficha.', 'sexo');
  if (ficha.sexo === 'M' && (cobertura.total || parto.data))
    throw falha(409, 'REGISTRO_INCOERENTE', 'Há inseminações ou partos nesta ficha.', 'sexo');
  const [touro] = await tx.select({ id: touros.id }).from(touros).where(eq(touros.animalId, ficha.id));
  if (touro && ficha.sexo !== 'M')
    throw falha(409, 'REGISTRO_INCOERENTE', 'Este animal é um touro do catálogo.', 'sexo');
  const datas = [leite, saude, periodo, pendente, cobertura, parto]
    .flatMap((r) => (r.data ? [r.data] : []))
    .sort();
  if (ficha.nascimento && datas[0] && datas[0] < ficha.nascimento)
    throw falha(
      409,
      'REGISTRO_INCOERENTE',
      'Há registros anteriores ao nascimento informado.',
      'nascimento',
    );
  const [origem] = await tx
    .select({ maeId: partos.maeId, data: partos.data })
    .from(partosCrias)
    .innerJoin(partos, eq(partosCrias.partoId, partos.id))
    .where(and(eq(partosCrias.animalId, ficha.id), eq(partosCrias.vigente, true)));
  if (origem && (origem.maeId !== ficha.maeId || origem.data !== ficha.nascimento))
    throw falha(
      409,
      'PARTO_INCOERENTE',
      'Mãe e nascimento vêm do parto registrado. Cancele o parto antes de mudar estes dados.',
      origem.maeId !== ficha.maeId ? 'maeId' : 'nascimento',
    );
}
