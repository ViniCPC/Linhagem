import { and, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Transacao } from './banco';
import { falha } from './http';
import { chavesIdempotencia as chaves } from './schema';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * Executa uma intenção de escrita uma única vez por usuário e chave.
 * Um envio simultâneo com a mesma chave espera a primeira transação e recebe o mesmo recibo.
 * Se a operação falhar, a chave é desfeita com ela e pode ser usada de novo.
 */
export async function idempotente<T>(
  tx: Transacao,
  usuarioId: string,
  chave: string | undefined,
  conteudo: readonly unknown[],
  executar: () => Promise<T>,
): Promise<T> {
  if (!chave || !uuid.test(chave))
    throw falha(400, 'CHAVE_IDEMPOTENCIA', 'Envie Idempotency-Key com um UUID por intenção de escrita.');
  const resumo = createHash('sha256').update(JSON.stringify(conteudo)).digest('hex');
  const onde = and(eq(chaves.usuarioId, usuarioId), eq(chaves.chave, chave));
  const [nova] = await tx
    .insert(chaves)
    .values({ usuarioId, chave, resumo })
    .onConflictDoNothing()
    .returning({ chave: chaves.chave });
  if (!nova) {
    const [anterior] = await tx.select().from(chaves).where(onde);
    if (anterior.resumo !== resumo)
      throw falha(409, 'CHAVE_REUTILIZADA', 'Esta chave já foi usada com outro conteúdo.');
    return anterior.resposta as T;
  }
  const resposta = JSON.parse(JSON.stringify(await executar())) as T;
  await tx.update(chaves).set({ resposta }).where(onde);
  return resposta;
}
