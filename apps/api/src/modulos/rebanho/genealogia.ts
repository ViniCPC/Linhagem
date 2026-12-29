import { eq, inArray, or, sql } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { falha } from '../../plataforma/http';
import { animais } from '../../plataforma/schema';

type Animal = typeof animais.$inferSelect;
type Pais = { paiId: string | null; maeId: string | null };
const presentes = (ids: (string | null)[]) => ids.filter((id): id is string => id !== null);

/** Uma trava comum impede que duas edições simultâneas fechem um ciclo. */
export const travarGenealogia = (tx: Transacao) =>
  tx.execute(sql`select pg_advisory_xact_lock(41012002)`);

/** Verifica identidades sem acessar o banco. */
export function conferirIdentidades(id: string, { paiId, maeId }: Pais) {
  if (paiId === id || maeId === id)
    throw falha(
      400,
      'PROPRIO_ANIMAL',
      'O animal não pode ser pai ou mãe de si mesmo.',
      paiId === id ? 'paiId' : 'maeId',
    );
  if (paiId && paiId === maeId)
    throw falha(400, 'PAIS_IGUAIS', 'Pai e mãe devem ser animais diferentes.', 'maeId');
}
/** Consultas e alterações da ascendência exigem a trava comum. */
export async function conferirPais(tx: Transacao, id: string, { paiId, maeId }: Pais) {
  conferirIdentidades(id, { paiId, maeId });
  const ids = presentes([paiId, maeId]);
  if (!ids.length) return;
  const achados = await tx.select({ id: animais.id }).from(animais).where(inArray(animais.id, ids));
  for (const [campo, valor] of [
    ['paiId', paiId],
    ['maeId', maeId],
  ] as const)
    if (valor && !achados.some((a) => a.id === valor))
      throw falha(400, 'ANCESTRAL_AUSENTE', 'Escolha um animal já cadastrado.', campo);
  // UNION descarta repetidos e percorre toda a ascendência conhecida.
  const { rows } = await tx.execute(sql`
    with recursive ascendencia(id) as (
      select a.id from animais a where ${inArray(sql`a.id`, ids)}
      union
      select p.id from ascendencia s
        join animais a on a.id = s.id
        join animais p on p.id = a.pai_id or p.id = a.mae_id
    )
    select 1 from ascendencia where id = ${id} limit 1`);
  if (rows.length)
    throw falha(
      409,
      'CICLO_GENEALOGICO',
      'Este vínculo formaria um ciclo. O animal já é ancestral do pai ou da mãe informada.',
    );
}

/** Confere sexo e nascimento conhecidos contra pais e crias já registrados. */
export async function conferirFamilia(tx: Transacao, ficha: Animal) {
  const recusar = (mensagem: string) => falha(409, 'FILIACAO_INCOERENTE', mensagem);
  const ids = presentes([ficha.paiId, ficha.maeId]);
  const pais = ids.length ? await tx.select().from(animais).where(inArray(animais.id, ids)) : [];
  const crias = await tx
    .select()
    .from(animais)
    .where(or(eq(animais.paiId, ficha.id), eq(animais.maeId, ficha.id)));
  const vinculos = [
    ...pais.map((ancestral) => ({ ancestral, cria: ficha })),
    ...crias.map((cria) => ({ ancestral: ficha, cria })),
  ];
  for (const { ancestral, cria } of vinculos) {
    const pai = cria.paiId === ancestral.id;
    if (ancestral.sexo === (pai ? 'F' : 'M'))
      throw recusar(
        pai
          ? 'Um animal registrado como pai não pode ser fêmea.'
          : 'Um animal registrado como mãe não pode ser macho.',
      );
    if (ancestral.nascimento && cria.nascimento && ancestral.nascimento >= cria.nascimento)
      throw recusar('O nascimento do pai e da mãe deve ser anterior ao da cria.');
  }
  for (const [id, oposto] of [
    [ficha.paiId, animais.maeId],
    [ficha.maeId, animais.paiId],
  ] as const) {
    if (!id) continue;
    const [outro] = await tx.select({ id: animais.id }).from(animais).where(eq(oposto, id)).limit(1);
    if (outro) throw recusar('Este animal já aparece como pai e como mãe em fichas diferentes.');
  }
  const nomear = (id: string | null) => {
    const a = pais.find((p) => p.id === id);
    return a ? [a.brinco, a.nome].filter(Boolean).join(' · ') || 'Sem identificação' : null;
  };
  return { pai: nomear(ficha.paiId), mae: nomear(ficha.maeId) };
}
