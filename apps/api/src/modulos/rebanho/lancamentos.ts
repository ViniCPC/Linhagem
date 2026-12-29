import { eq, sql } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { falha } from '../../plataforma/http';
import {
  animais,
  lactacoes,
  lactacoesPendentes,
  ocorrencias,
  producoes,
  touros,
} from '../../plataforma/schema';
import { dataNaFazenda } from '../../plataforma/tempo';

/** Animal com período documentado que inclui o dia de hoje. */
export const emLactacao = () => {
  const hoje = dataNaFazenda();
  return sql`exists (select 1 from ${lactacoes} where ${lactacoes.animalId} = ${animais.id}
    and ${lactacoes.inicio} <= ${hoje} and (${lactacoes.fim} is null or ${lactacoes.fim} > ${hoje}))`;
};
export const comPendencia = sql`exists (select 1 from ${lactacoesPendentes}
  where ${lactacoesPendentes.animalId} = ${animais.id} and ${lactacoesPendentes.resolvidaEm} is null)`;

/** Impede que uma correção de sexo ou nascimento contradiga registros existentes. */
export async function conferirLancamentos(tx: Transacao, ficha: typeof animais.$inferSelect) {
  const primeira = (tabela: typeof producoes | typeof ocorrencias) =>
    tx
      .select({ data: sql<string | null>`min(${tabela.data})::text` })
      .from(tabela)
      .where(eq(tabela.animalId, ficha.id));
  const [[leite], [saude], [periodo], [pendente]] = [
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
  ];
  if (ficha.sexo === 'M' && (leite.data || periodo.data || pendente.data))
    throw falha(409, 'REGISTRO_INCOERENTE', 'Há registros de leite ou lactação nesta ficha.', 'sexo');
  const [touro] = await tx.select({ id: touros.id }).from(touros).where(eq(touros.animalId, ficha.id));
  if (touro && ficha.sexo !== 'M')
    throw falha(409, 'REGISTRO_INCOERENTE', 'Este animal é um touro do catálogo.', 'sexo');
  const datas = [leite, saude, periodo, pendente].flatMap((r) => (r.data ? [r.data] : [])).sort();
  if (ficha.nascimento && datas[0] && datas[0] < ficha.nascimento)
    throw falha(
      409,
      'REGISTRO_INCOERENTE',
      'Há registros anteriores ao nascimento informado.',
      'nascimento',
    );
}
