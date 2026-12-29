import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Banco, violou, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { idempotente } from '../../plataforma/idempotencia';
import {
  animais,
  fornecedores,
  inseminacoes,
  lotes,
  movimentos,
  touros,
  usuarios,
  type SituacaoCusto,
  type TipoMovimento,
} from '../../plataforma/schema';
import { auditar, correcoes } from '../auditoria/auditoria';
import { Pagina } from '../identidade/dto';
import { confirmarEscrita } from '../identidade/usuarios.service';
import {
  AlterarLote,
  Conciliar,
  Estornar,
  ListarLotes,
  NovoLote,
  NovoMovimento,
  type TipoAvulso,
} from './dto';

type Lote = typeof lotes.$inferSelect;
type Movimento = typeof movimentos.$inferSelect;
type NovaVariacao = Pick<Movimento, 'tipo' | 'variacao' | 'motivo'> &
  Partial<Pick<Movimento, 'estornaId' | 'inseminacaoId'>>;
const leitura = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
const sinais: Record<TipoAvulso, 1 | -1> = {
  ENTRADA: 1,
  AJUSTE_ENTRADA: 1,
  SAIDA: -1,
  AJUSTE_SAIDA: -1,
};
const loteAusente = () => falha(404, 'LOTE_AUSENTE', 'Lote não encontrado.');
const loteRepetido = () =>
  falha(409, 'LOTE_EXISTENTE', 'Já existe este código para o mesmo touro e fornecedor.', 'codigo');
const referenciaAusente = (campo: 'touroId' | 'fornecedorId' | 'loteId') =>
  falha(400, 'REFERENCIA_AUSENTE', 'Escolha um cadastro existente.', campo);

/** Custo desconhecido não tem valor. Doação custa zero. Os demais exigem o valor informado. */
function conferirCusto(situacao: SituacaoCusto, centavos: number | null | undefined) {
  if (situacao === 'INFORMADO') {
    if (centavos == null)
      throw falha(400, 'CUSTO_INVALIDO', 'Informe o custo por dose.', 'custoCentavos');
    return centavos;
  }
  if (centavos)
    throw falha(400, 'CUSTO_INVALIDO', 'Esta situação de custo não aceita valor.', 'custoCentavos');
  return situacao === 'DOACAO' ? 0 : null;
}
const apresentar = (m: Movimento, autor: string) => ({
  id: m.id,
  loteId: m.loteId,
  tipo: m.tipo as TipoMovimento,
  quantidade: Math.abs(m.variacao),
  variacao: m.variacao,
  saldoApos: m.saldoApos,
  motivo: m.motivo,
  estornaId: m.estornaId,
  inseminacaoId: m.inseminacaoId,
  autor,
  criadoEm: m.criadoEm,
});

/** Condição da lista de lotes, também usada pelo relatório de estoque. */
export const filtroLotes = (q: ListarLotes) =>
  and(
    q.touroId ? eq(lotes.touroId, q.touroId) : undefined,
    q.fornecedorId ? eq(lotes.fornecedorId, q.fornecedorId) : undefined,
    q.disponivel ? and(eq(lotes.ativo, true), gt(lotes.saldo, 0)) : undefined,
  );
@Injectable()
export class LotesService {
  constructor(private readonly banco: Banco) {}
  private readonly resumo = {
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
  private consulta(tx: Transacao) {
    return tx
      .select(this.resumo)
      .from(lotes)
      .innerJoin(touros, eq(lotes.touroId, touros.id))
      .innerJoin(animais, eq(touros.animalId, animais.id))
      .innerJoin(fornecedores, eq(lotes.fornecedorId, fornecedores.id));
  }
  listar(q: ListarLotes) {
    const onde = filtroLotes(q);
    return this.banco.db.transaction(async (tx) => {
      const itens = await this.consulta(tx)
        .where(onde)
        .orderBy(animais.nome, touros.id, lotes.codigo, lotes.id)
        .limit(q.limite)
        .offset((q.pagina - 1) * q.limite);
      const [totais] = await tx
        .select({ total: count(), doses: sql<number>`coalesce(sum(${lotes.saldo}), 0)::int` })
        .from(lotes)
        .where(onde);
      return { itens, ...totais, pagina: q.pagina, limite: q.limite };
    }, leitura);
  }
  detalhar(id: string) {
    return this.banco.db.transaction(async (tx) => {
      const [lote] = await this.consulta(tx).where(eq(lotes.id, id));
      if (!lote) throw loteAusente();
      // Entradas e saídas desconsideram o movimento estornado e o próprio estorno.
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
      const { soma, ...totais } = rows[0];
      const rastro = await correcoes(tx, 'lotes', [id]);
      return {
        ...lote,
        ...totais,
        somaMovimentos: soma,
        divergente: soma !== lote.saldo,
        correcoes: rastro.get(id) ?? [],
      };
    }, leitura);
  }
  private async conferirReferencias(tx: Transacao, touroId?: string, fornecedorId?: string) {
    if (touroId) {
      const [t] = await tx.select({ id: touros.id }).from(touros).where(eq(touros.id, touroId));
      if (!t) throw referenciaAusente('touroId');
    }
    if (fornecedorId) {
      const [f] = await tx
        .select({ id: fornecedores.id })
        .from(fornecedores)
        .where(eq(fornecedores.id, fornecedorId));
      if (!f) throw referenciaAusente('fornecedorId');
    }
  }
  async criar(dto: NovoLote, req: Pedido) {
    const custoCentavos = conferirCusto(dto.custoSituacao, dto.custoCentavos);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.conferirReferencias(tx, dto.touroId, dto.fornecedorId);
      const [novo] = await tx
        .insert(lotes)
        .values({ ...dto, custoCentavos })
        .onConflictDoNothing()
        .returning();
      if (!novo) throw loteRepetido();
      await auditar(tx, req.ator.id, 'lotes', novo.id, 'CADASTRO', 'Lote cadastrado', {
        depois: novo,
      });
      return novo;
    });
  }
  async alterar(id: string, dto: AlterarLote, req: Pedido) {
    const { versao, motivo, custoSituacao, custoCentavos, ...campos } = dto;
    if (custoSituacao === undefined && custoCentavos != null)
      throw falha(400, 'CUSTO_INVALIDO', 'Informe também a situação do custo.', 'custoSituacao');
    const custo = custoSituacao && {
      custoSituacao,
      custoCentavos: conferirCusto(custoSituacao, custoCentavos),
    };
    if (!custo && Object.values(campos).every((v) => v === undefined))
      throw falha(400, 'ALTERACAO_VAZIA', 'Informe ao menos um campo para corrigir.');
    return this.banco.db
      .transaction(async (tx) => {
        await confirmarEscrita(tx, req, ['ADMIN']);
        const antes = await this.travar(tx, id);
        if (antes.versao !== versao)
          throw falha(409, 'VERSAO_DESATUALIZADA', 'O lote foi alterado. Confira os dados atuais.');
        const { touroId, fornecedorId } = campos;
        if (
          (touroId && touroId !== antes.touroId) ||
          (fornecedorId && fornecedorId !== antes.fornecedorId)
        ) {
          const [movimento] = await tx
            .select({ id: movimentos.id })
            .from(movimentos)
            .where(eq(movimentos.loteId, id))
            .limit(1);
          if (movimento)
            throw falha(
              409,
              'LOTE_COM_MOVIMENTO',
              'Touro e fornecedor não mudam depois da primeira entrada.',
              touroId && touroId !== antes.touroId ? 'touroId' : 'fornecedorId',
            );
          await this.conferirReferencias(tx, touroId, fornecedorId);
        }
        const [depois] = await tx
          .update(lotes)
          .set({ ...campos, ...custo, versao: versao + 1 })
          .where(and(eq(lotes.id, id), eq(lotes.versao, versao)))
          .returning();
        await auditar(tx, req.ator.id, 'lotes', id, 'CORRECAO', motivo, { antes, depois });
        return depois;
      })
      .catch((erro: unknown) => {
        throw violou(erro, 'lotes_codigo_idx') ? loteRepetido() : erro;
      });
  }
  async extrato(id: string, q: Pagina) {
    const estorno = alias(movimentos, 'estorno'),
      original = alias(movimentos, 'original');
    return this.banco.db.transaction(async (tx) => {
      const [lote] = await tx.select({ id: lotes.id }).from(lotes).where(eq(lotes.id, id));
      if (!lote) throw loteAusente();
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
      return {
        itens: linhas.map(({ movimento, autor, ...vinculos }) => ({
          ...apresentar(movimento, autor),
          ...vinculos,
        })),
        total,
        pagina: q.pagina,
        limite: q.limite,
      };
    }, leitura);
  }
  /** Toda escrita no lote começa aqui. A trava ordena as disputas pela última dose. */
  private async travar(tx: Transacao, id: string): Promise<Lote> {
    const [lote] = await tx.select().from(lotes).where(eq(lotes.id, id)).for('update');
    if (!lote) throw loteAusente();
    return lote;
  }
  private async somar(tx: Transacao, id: string) {
    const [{ soma }] = await tx
      .select({ soma: sql<number>`coalesce(sum(${movimentos.variacao}), 0)::int` })
      .from(movimentos)
      .where(eq(movimentos.loteId, id));
    return soma;
  }
  /**
   * Grava movimento e saldo na transação recebida. Outros módulos usam este método
   * para que a baixa e o registro que a motivou sejam gravados juntos.
   */
  async movimentar(tx: Transacao, loteId: string, dados: NovaVariacao, ator: Pedido['ator']) {
    const lote = await this.travar(tx, loteId);
    if (dados.variacao < 0 && (await this.somar(tx, loteId)) !== lote.saldo)
      throw falha(
        409,
        'SALDO_DIVERGENTE',
        'O saldo diverge do extrato. As baixas estão bloqueadas até a conferência física.',
      );
    const saldoApos = lote.saldo + dados.variacao;
    if (saldoApos < 0)
      throw falha(
        409,
        'SALDO_INSUFICIENTE',
        `O lote tem ${lote.saldo} ${lote.saldo === 1 ? 'dose' : 'doses'}. A operação precisa de ${-dados.variacao}.`,
        'quantidade',
      );
    return this.registrar(tx, loteId, dados, saldoApos, ator);
  }
  private async registrar(
    tx: Transacao,
    loteId: string,
    dados: NovaVariacao,
    saldoApos: number,
    ator: Pedido['ator'],
  ) {
    const [novo] = await tx
      .insert(movimentos)
      .values({ ...dados, loteId, saldoApos, autorId: ator.id })
      .returning();
    await tx.update(lotes).set({ saldo: saldoApos }).where(eq(lotes.id, loteId));
    await auditar(tx, ator.id, 'movimentos', novo.id, dados.tipo, dados.motivo, { depois: novo });
    return apresentar(novo, ator.nome);
  }
  lancar(loteId: string, dto: NovoMovimento, chave: string | undefined, req: Pedido) {
    const { tipo, quantidade, motivo } = dto;
    const ajuste = tipo === 'AJUSTE_ENTRADA' || tipo === 'AJUSTE_SAIDA';
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ajuste ? ['ADMIN'] : ['ADMIN', 'OPERADOR']);
      return idempotente(tx, req.ator.id, chave, ['movimento', loteId, tipo, quantidade, motivo], () =>
        this.movimentar(tx, loteId, { tipo, variacao: sinais[tipo] * quantidade, motivo }, req.ator),
      );
    });
  }
  estornar(id: string, dto: Estornar, chave: string | undefined, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      return idempotente(tx, req.ator.id, chave, ['estorno', id, dto.motivo], async () => {
        const [original] = await tx.select().from(movimentos).where(eq(movimentos.id, id));
        if (!original) throw falha(404, 'MOVIMENTO_AUSENTE', 'Movimento não encontrado.');
        if (original.inseminacaoId)
          throw falha(
            409,
            'MOVIMENTO_DE_INSEMINACAO',
            'Esta baixa pertence a uma inseminação. Corrija a inseminação para devolver a dose.',
          );
        if (original.tipo === 'ESTORNO')
          throw falha(
            409,
            'ESTORNO_DE_ESTORNO',
            'Um estorno não é estornado. Registre um novo movimento.',
          );
        return this.reverter(tx, original, dto.motivo, req.ator);
      });
    });
  }
  private async reverter(tx: Transacao, original: Movimento, motivo: string, ator: Pedido['ator']) {
    await this.travar(tx, original.loteId);
    const [repetido] = await tx
      .select({ id: movimentos.id })
      .from(movimentos)
      .where(eq(movimentos.estornaId, original.id));
    if (repetido) throw falha(409, 'JA_ESTORNADO', 'Este movimento já foi estornado.');
    return this.movimentar(
      tx,
      original.loteId,
      {
        tipo: 'ESTORNO',
        variacao: -original.variacao,
        motivo,
        estornaId: original.id,
        inseminacaoId: original.inseminacaoId,
      },
      ator,
    );
  }
  /**
   * Trava e identifica o lote citado por outro módulo. A trava precisa vir antes de gravar um
   * registro que aponte para o lote. Na ordem inversa, duas transações esperariam uma pela outra.
   */
  async reservar(tx: Transacao, loteId: string) {
    const [lote] = await tx
      .select({ touroId: lotes.touroId, codigo: lotes.codigo, ativo: lotes.ativo })
      .from(lotes)
      .where(eq(lotes.id, loteId))
      .for('update');
    if (!lote) throw referenciaAusente('loteId');
    if (!lote.ativo) throw falha(409, 'LOTE_INATIVO', 'Este lote está inativo.', 'loteId');
    return lote;
  }
  /** Devolve ao lote a dose baixada por uma inseminação. */
  async devolverDose(tx: Transacao, inseminacaoId: string, motivo: string, ator: Pedido['ator']) {
    const [baixa] = await tx
      .select()
      .from(movimentos)
      .where(and(eq(movimentos.inseminacaoId, inseminacaoId), eq(movimentos.tipo, 'SAIDA')));
    if (!baixa) throw falha(409, 'BAIXA_AUSENTE', 'Esta inseminação não tem baixa no estoque.');
    return this.reverter(tx, baixa, motivo, ator);
  }
  /** Encerra uma divergência com a contagem física. O histórico anterior permanece. */
  conciliar(loteId: string, dto: Conciliar, chave: string | undefined, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      return idempotente(
        tx,
        req.ator.id,
        chave,
        ['conciliacao', loteId, dto.contagem, dto.motivo],
        async () => {
          const lote = await this.travar(tx, loteId);
          const soma = await this.somar(tx, loteId);
          if (soma === lote.saldo)
            throw falha(409, 'SEM_DIVERGENCIA', 'O saldo confere com o extrato. Use um ajuste.');
          const variacao = dto.contagem - soma;
          if (variacao)
            await this.registrar(
              tx,
              loteId,
              {
                tipo: variacao > 0 ? 'AJUSTE_ENTRADA' : 'AJUSTE_SAIDA',
                variacao,
                motivo: dto.motivo,
              },
              dto.contagem,
              req.ator,
            );
          else await tx.update(lotes).set({ saldo: dto.contagem }).where(eq(lotes.id, loteId));
          await auditar(tx, req.ator.id, 'lotes', loteId, 'CONCILIACAO', dto.motivo, {
            saldoAnterior: lote.saldo,
            somaMovimentos: soma,
            contagem: dto.contagem,
          });
          return { loteId, saldo: dto.contagem, saldoAnterior: lote.saldo, somaMovimentos: soma };
        },
      );
    });
  }
}
