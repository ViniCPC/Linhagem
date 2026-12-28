import type { Transacao } from '../../plataforma/banco';
import { auditoria } from '../../plataforma/schema';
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
