import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Transacao } from '../../../plataforma/banco';
import { falha } from '../../../plataforma/http';
import {
  animais,
  fornecedores,
  inseminacoes,
  lotes,
  movimentos,
  touros,
  usuarios,
} from '../../../plataforma/schema';
import type { Pagina } from '../../identidade/dto';
import type { ListarLotes } from '../dto';

export type Lote = typeof lotes.$inferSelect;
export type Movimento = typeof movimentos.$inferSelect;
const loteAusente = () => falha(404, 'LOTE_AUSENTE', 'Lote não encontrado.');
const resumo = {
  id: lotes.id,
  codigo: lotes.codigo,
  localizacao: lotes.localizacao,
  custoSituacao: lotes.custoSituacao,
  custoCentavos: lotes.custoCentavos,
  ativo: lotes.ativo,
  saldo: lotes.saldo,
  versao: lotes.versao,
  touro: {
    id: touros.id,
    animalId: touros.animalId,
    nome: animais.nome,
    brinco: animais.brinco,
    central: touros.central,
    codigo: touros.codigo,
  },
  fornecedor: { id: fornecedores.id, nome: fornecedores.nome },
};
/** Condição da lista de lotes, também usada pelo relatório de estoque. */
export const filtroLotes = (q: ListarLotes) =>
  and(
    q.touroId ? eq(lotes.touroId, q.touroId) : undefined,
    q.fornecedorId ? eq(lotes.fornecedorId, q.fornecedorId) : undefined,
    q.disponivel ? and(eq(lotes.ativo, true), gt(lotes.saldo, 0)) : undefined,
  );
/** Consultas e gravações de lotes e movimentos. Tudo roda na transação de quem chama. */
@Injectable()
export class LotesRepository {
  private consulta(tx: Transacao) {
    return tx
      .select(resumo)
      .from(lotes)
      .innerJoin(touros, eq(lotes.touroId, touros.id))
      .innerJoin(animais, eq(touros.animalId, animais.id))
      .innerJoin(fornecedores, eq(lotes.fornecedorId, fornecedores.id));
  }
  async listar(tx: Transacao, q: ListarLotes) {
    const onde = filtroLotes(q);
    const itens = await this.consulta(tx)
      .where(onde)
      .orderBy(animais.nome, touros.id, lotes.codigo, lotes.id)
      .limit(q.limite)
      .offset((q.pagina - 1) * q.limite);
    const [totais] = await tx
      .select({ total: count(), doses: sql<number>`coalesce(sum(${lotes.saldo}), 0)::int` })
      .from(lotes)
      .where(onde);
    return { itens, ...totais };
  }
  async detalhar(tx: Transacao, id: string) {
    const [lote] = await this.consulta(tx).where(eq(lotes.id, id));
    if (!lote) throw loteAusente();
    return lote;
  }
  /** Entradas e saídas desconsideram o movimento estornado e o próprio estorno. */
  async totaisDoExtrato(tx: Transacao, id: string) {
    const { rows } = await tx.execute<{
      soma: number;
      entradas: number;
      saidas: number;
      movimentos: number;
    }>(sql`
      select coalesce(sum(m.variacao), 0)::int as soma,
        coalesce(sum(m.variacao) filter (where m.variacao > 0 and m.tipo <> 'ESTORNO' and e.id is null), 0)::int as entradas,
        coalesce(-sum(m.variacao) filter (where m.variacao < 0 and m.tipo <> 'ESTORNO' and e.id is null), 0)::int as saidas,
        count(*)::int as movimentos
      from movimentos m left join movimentos e on e.estorna_id = m.id
      where m.lote_id = ${id}`);
    return rows[0];
  }
  async extrato(tx: Transacao, id: string, q: Pagina) {
    const [lote] = await tx.select({ id: lotes.id }).from(lotes).where(eq(lotes.id, id));
    if (!lote) throw loteAusente();
    const estorno = alias(movimentos, 'estorno'),
      original = alias(movimentos, 'original');
    const linhas = await tx
      .select({
        movimento: movimentos,
        autor: usuarios.nome,
        estornadoPor: estorno.id,
        matrizId: inseminacoes.matrizId,
        tipoOriginal: original.tipo,
      })
      .from(movimentos)
      .innerJoin(usuarios, eq(movimentos.autorId, usuarios.id))
      .leftJoin(estorno, eq(estorno.estornaId, movimentos.id))
      .leftJoin(original, eq(movimentos.estornaId, original.id))
      .leftJoin(inseminacoes, eq(movimentos.inseminacaoId, inseminacoes.id))
      .where(eq(movimentos.loteId, id))
      .orderBy(desc(movimentos.ordem))
      .limit(q.limite)
      .offset((q.pagina - 1) * q.limite);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(movimentos)
      .where(eq(movimentos.loteId, id));
    return { linhas, total };
  }
  /** Toda escrita no lote começa por uma trava. Ela ordena as disputas pela última dose. */
  async procurarTravando(tx: Transacao, id: string): Promise<Lote | undefined> {
    const [lote] = await tx.select().from(lotes).where(eq(lotes.id, id)).for('update');
    return lote;
  }
  async travar(tx: Transacao, id: string): Promise<Lote> {
    const lote = await this.procurarTravando(tx, id);
    if (!lote) throw loteAusente();
    return lote;
  }
  async somar(tx: Transacao, id: string) {
    const [{ soma }] = await tx
      .select({ soma: sql<number>`coalesce(sum(${movimentos.variacao}), 0)::int` })
      .from(movimentos)
      .where(eq(movimentos.loteId, id));
    return soma;
  }
  async existeTouro(tx: Transacao, id: string) {
    const [t] = await tx.select({ id: touros.id }).from(touros).where(eq(touros.id, id));
    return !!t;
  }
  async existeFornecedor(tx: Transacao, id: string) {
    const [f] = await tx
      .select({ id: fornecedores.id })
      .from(fornecedores)
      .where(eq(fornecedores.id, id));
    return !!f;
  }
  async temMovimento(tx: Transacao, id: string) {
    const [m] = await tx
      .select({ id: movimentos.id })
      .from(movimentos)
      .where(eq(movimentos.loteId, id))
      .limit(1);
    return !!m;
  }
  /** Indefinido quando o código já existe para o mesmo touro e fornecedor. */
  async inserir(tx: Transacao, dados: typeof lotes.$inferInsert): Promise<Lote | undefined> {
    const [novo] = await tx.insert(lotes).values(dados).onConflictDoNothing().returning();
    return novo;
  }
  async alterar(tx: Transacao, id: string, versao: number, dados: Partial<Lote>) {
    const [depois] = await tx
      .update(lotes)
      .set({ ...dados, versao: versao + 1 })
      .where(and(eq(lotes.id, id), eq(lotes.versao, versao)))
      .returning();
    return depois;
  }
  definirSaldo(tx: Transacao, id: string, saldo: number) {
    return tx.update(lotes).set({ saldo }).where(eq(lotes.id, id));
  }
  async inserirMovimento(tx: Transacao, dados: typeof movimentos.$inferInsert) {
    const [novo] = await tx.insert(movimentos).values(dados).returning();
    return novo;
  }
  async movimento(tx: Transacao, id: string): Promise<Movimento | undefined> {
    const [m] = await tx.select().from(movimentos).where(eq(movimentos.id, id));
    return m;
  }
  async temEstorno(tx: Transacao, movimentoId: string) {
    const [m] = await tx
      .select({ id: movimentos.id })
      .from(movimentos)
      .where(eq(movimentos.estornaId, movimentoId));
    return !!m;
  }
  async baixaDaInseminacao(tx: Transacao, id: string): Promise<Movimento | undefined> {
    const [baixa] = await tx
      .select()
      .from(movimentos)
      .where(and(eq(movimentos.inseminacaoId, id), eq(movimentos.tipo, 'SAIDA')));
    return baixa;
  }
}
