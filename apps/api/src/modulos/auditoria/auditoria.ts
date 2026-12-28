import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { auditoria, usuarios } from '../../plataforma/schema';
export function auditar(
  tx: Transacao,
  autorId: string | null,
  entidade: string,
  entidadeId: string,
  acao: string,
  motivo: string,
  detalhes?: Record<string, unknown>,
) {
  return tx.insert(auditoria).values({ autorId, entidade, entidadeId, acao, motivo, detalhes });
}
/** Correções de cada registro, da mais recente para a mais antiga. */
export async function correcoes(tx: Transacao, entidade: string, ids: string[]) {
  const porId = new Map<string, Correcao[]>();
  if (!ids.length) return porId;
  const eventos = await tx
    .select({
      entidadeId: auditoria.entidadeId,
      instante: auditoria.instante,
      autor: usuarios.nome,
      motivo: auditoria.motivo,
      detalhes: auditoria.detalhes,
    })
    .from(auditoria)
    .leftJoin(usuarios, eq(auditoria.autorId, usuarios.id))
    .where(
      and(
        eq(auditoria.entidade, entidade),
        inArray(auditoria.entidadeId, ids),
        eq(auditoria.acao, 'CORRECAO'),
      ),
    )
    .orderBy(desc(auditoria.instante), desc(auditoria.id));
  for (const { entidadeId, detalhes, ...e } of eventos)
    porId.set(entidadeId, [...(porId.get(entidadeId) ?? []), { ...e, antes: detalhes?.antes }]);
  return porId;
}
export type Correcao = { instante: Date; autor: string | null; motivo: string; antes: unknown };
