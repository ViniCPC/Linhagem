import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Banco, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { idempotente } from '../../plataforma/idempotencia';
import {
  animais,
  inseminacoes,
  lotes,
  movimentos,
  partos,
  resultados,
  touros,
  usuarios,
} from '../../plataforma/schema';
import { dataNaFazenda } from '../../plataforma/tempo';
import { auditar } from '../auditoria/auditoria';
import { MovimentacoesService } from '../estoque/services/movimentacoes.service';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { BuscarInseminacoes, CancelarInseminacao, NovaInseminacao, NovoResultado } from './dto';

const leitura = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
const ausente = () => falha(404, 'INSEMINACAO_AUSENTE', 'Inseminação não encontrada.');
export const conferirPeriodo = ({ de, ate }: { de?: string; ate?: string }) => {
  if (de && ate && de > ate)
    throw falha(400, 'INTERVALO_INVALIDO', 'A data inicial deve vir antes da final.', 'de');
};
/** Cada origem aceita somente os campos que lhe dão sentido. */
function conferirOrigem({ origem, data, loteId, touroId, referencia }: NovaInseminacao) {
  const recusar = (mensagem: string, campo: string) => falha(400, 'ORIGEM_INVALIDA', mensagem, campo);
  if (origem === 'ATUAL') {
    if (!data) throw recusar('Informe a data da inseminação.', 'data');
    if (!loteId) throw recusar('Informe o lote da dose.', 'loteId');
    if (touroId) throw recusar('O touro é definido pelo lote.', 'touroId');
    if (referencia) throw recusar('A referência pertence ao registro histórico.', 'referencia');
  } else {
    if (loteId) throw recusar('O registro histórico não usa lote nem baixa dose.', 'loteId');
    if (!referencia) throw recusar('Informe a fonte do registro histórico.', 'referencia');
  }
}

@Injectable()
export class InseminacoesService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
    private readonly estoque: MovimentacoesService,
  ) {}
  private async ler(tx: Transacao, onde: ReturnType<typeof and>, limite = 1, salto = 0) {
    const matriz = alias(animais, 'matriz'),
      pai = alias(animais, 'pai'),
      autor = alias(usuarios, 'autor'),
      cancelador = alias(usuarios, 'cancelador');
    const itens = await tx
      .select({
        id: inseminacoes.id,
        origem: inseminacoes.origem,
        data: inseminacoes.data,
        referencia: inseminacoes.referencia,
        criadaEm: inseminacoes.criadaEm,
        autor: autor.nome,
        matriz: { id: matriz.id, brinco: matriz.brinco, nome: matriz.nome },
        lote: { id: lotes.id, codigo: lotes.codigo },
        touro: {
          id: touros.id,
          animalId: touros.animalId,
          brinco: pai.brinco,
          nome: pai.nome,
          central: touros.central,
          codigo: touros.codigo,
        },
        canceladaEm: inseminacoes.canceladaEm,
        canceladaPor: cancelador.nome,
        cancelamentoMotivo: inseminacoes.cancelamentoMotivo,
        doseUsada: inseminacoes.doseUsada,
        partoId: partos.id,
      })
      .from(inseminacoes)
      .innerJoin(matriz, eq(inseminacoes.matrizId, matriz.id))
      .innerJoin(autor, eq(inseminacoes.autorId, autor.id))
      .leftJoin(cancelador, eq(inseminacoes.canceladaPor, cancelador.id))
      .leftJoin(lotes, eq(inseminacoes.loteId, lotes.id))
      .leftJoin(touros, eq(inseminacoes.touroId, touros.id))
      .leftJoin(pai, eq(touros.animalId, pai.id))
      .leftJoin(partos, and(eq(partos.inseminacaoId, inseminacoes.id), isNull(partos.canceladoEm)))
      .where(onde)
      .orderBy(sql`${inseminacoes.data} desc nulls last`, desc(inseminacoes.id))
      .limit(limite)
      .offset(salto);
    const ids = itens.map((i) => i.id);
    const informados = ids.length
      ? await tx
          .select({
            id: resultados.id,
            retificaId: resultados.retificaId,
            inseminacaoId: resultados.inseminacaoId,
            data: resultados.data,
            resultado: resultados.resultado,
            observacao: resultados.observacao,
            responsavel: resultados.responsavel,
            autor: usuarios.nome,
            criadoEm: resultados.criadoEm,
          })
          .from(resultados)
          .innerJoin(usuarios, eq(resultados.autorId, usuarios.id))
          .where(inArray(resultados.inseminacaoId, ids))
          .orderBy(asc(resultados.data), asc(resultados.criadoEm), asc(resultados.id))
      : [];
    return itens.map((i) => ({
      ...i,
      // O touro reúne duas tabelas. Sem ele, a junção traz um objeto só com nulos.
      touro: i.touro?.id ? i.touro : null,
      resultados: informados
        .filter((r) => r.inseminacaoId === i.id)
        .map(({ inseminacaoId: _, ...r }) => r),
    }));
  }
  async listar(q: BuscarInseminacoes) {
    conferirPeriodo(q);
    const onde = and(
      q.matrizId ? eq(inseminacoes.matrizId, q.matrizId) : undefined,
      q.de ? gte(inseminacoes.data, q.de) : undefined,
      q.ate ? lte(inseminacoes.data, q.ate) : undefined,
    );
    return this.banco.db.transaction(async (tx) => {
      const itens = await this.ler(tx, onde, q.limite, (q.pagina - 1) * q.limite);
      const [{ total }] = await tx.select({ total: count() }).from(inseminacoes).where(onde);
      return { itens, total, pagina: q.pagina, limite: q.limite };
    }, leitura);
  }
  detalhar(id: string) {
    return this.banco.db.transaction(async (tx) => {
      const [evento] = await this.ler(tx, and(eq(inseminacoes.id, id)));
      if (!evento) throw ausente();
      const extrato = await tx
        .select({
          id: movimentos.id,
          tipo: movimentos.tipo,
          variacao: movimentos.variacao,
          saldoApos: movimentos.saldoApos,
          motivo: movimentos.motivo,
          criadoEm: movimentos.criadoEm,
        })
        .from(movimentos)
        .where(eq(movimentos.inseminacaoId, id));
      return {
        ...evento,
        movimento: extrato.find((m) => m.tipo === 'SAIDA') ?? null,
        devolucao: extrato.find((m) => m.tipo === 'ESTORNO') ?? null,
      };
    }, leitura);
  }
  /**
   * Chave, evento, baixa, auditoria e recibo ficam na mesma transação. Uma queda em qualquer
   * ponto desfaz tudo, e a mesma chave pode ser enviada de novo.
   */
  async registrar(dto: NovaInseminacao, chave: string | undefined, req: Pedido) {
    conferirOrigem(dto);
    const { matrizId, origem, data = null, loteId = null, referencia = null } = dto;
    const conteudo = [origem, matrizId, data, loteId, dto.touroId ?? null, referencia];
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      return idempotente(tx, req.ator.id, chave, ['inseminacao', ...conteudo], async () => {
        const matriz = await this.animais.conferirRegistro(tx, matrizId, data, { femea: true });
        const lote = loteId ? await this.estoque.reservar(tx, loteId) : null;
        const touroId = lote ? lote.touroId : (dto.touroId ?? null);
        if (touroId && !lote) await this.conferirTouro(tx, touroId);
        const id = randomUUID();
        const nome = [matriz.brinco, matriz.nome].filter(Boolean).join(' · ');
        const baixa = loteId
          ? await this.estoque.movimentar(
              tx,
              loteId,
              {
                tipo: 'SAIDA',
                variacao: -1,
                motivo: `Inseminação de ${nome} em ${data!.split('-').reverse().join('/')}`,
                inseminacaoId: id,
              },
              req.ator,
            )
          : null;
        const [evento] = await tx
          .insert(inseminacoes)
          .values({ id, matrizId, origem, data, loteId, touroId, referencia, autorId: req.ator.id })
          .returning();
        await auditar(
          tx,
          req.ator.id,
          'inseminacoes',
          evento.id,
          'CADASTRO',
          origem === 'ATUAL' ? 'Inseminação registrada' : 'Inseminação histórica registrada',
          { depois: evento, movimentoId: baixa?.id ?? null },
        );
        return {
          id: evento.id,
          matrizId,
          origem,
          data,
          loteId,
          touroId,
          referencia,
          criadaEm: evento.criadaEm,
          movimento: baixa && { id: baixa.id, variacao: baixa.variacao, saldoApos: baixa.saldoApos },
        };
      });
    });
  }
  private async conferirTouro(tx: Transacao, touroId: string) {
    const [t] = await tx.select({ id: touros.id }).from(touros).where(eq(touros.id, touroId));
    if (!t) throw falha(400, 'REFERENCIA_AUSENTE', 'Escolha um touro do catálogo.', 'touroId');
  }
  /** Trava o evento. Resultado, parto e cancelamento passam por aqui em fila. */
  async travar(tx: Transacao, id: string) {
    const [evento] = await tx.select().from(inseminacoes).where(eq(inseminacoes.id, id)).for('update');
    return evento;
  }
  incluirResultado(id: string, dto: NovoResultado, req: Pedido) {
    const { retificaId, data, resultado, responsavel, observacao = null } = dto;
    if (resultado === 'OUTRO' && !observacao)
      throw falha(400, 'RESULTADO_SEM_DESCRICAO', 'Descreva o resultado informado.', 'observacao');
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, retificaId ? ['ADMIN'] : ['ADMIN', 'OPERADOR']);
      const evento = await this.travar(tx, id);
      if (!evento) throw ausente();
      if (evento.canceladaEm)
        throw falha(409, 'INSEMINACAO_CANCELADA', 'Esta inseminação foi cancelada.');
      if (data > dataNaFazenda())
        throw falha(400, 'DATA_FUTURA', 'A data não pode estar no futuro.', 'data');
      if (evento.data && data < evento.data)
        throw falha(400, 'DATA_ANTES_INSEMINACAO', 'A data é anterior à inseminação.', 'data');
      const anteriores = await tx.select().from(resultados).where(eq(resultados.inseminacaoId, id));
      if (retificaId) {
        if (!anteriores.some((r) => r.id === retificaId))
          throw falha(
            400,
            'REFERENCIA_INVALIDA',
            'Escolha um resultado desta inseminação.',
            'retificaId',
          );
        if (anteriores.some((r) => r.retificaId === retificaId))
          throw falha(409, 'JA_RETIFICADO', 'Este resultado já foi retificado.');
      }
      if (
        anteriores.some(
          (r) =>
            r.data === data &&
            r.resultado === resultado &&
            r.responsavel === responsavel &&
            r.observacao === observacao,
        )
      )
        throw falha(409, 'RESULTADO_REPETIDO', 'Este resultado já foi registrado.');
      const [novo] = await tx
        .insert(resultados)
        .values({
          retificaId,
          inseminacaoId: id,
          data,
          resultado,
          responsavel,
          observacao,
          autorId: req.ator.id,
        })
        .returning();
      await auditar(
        tx,
        req.ator.id,
        'resultados',
        novo.id,
        retificaId ? 'RETIFICACAO' : 'CADASTRO',
        retificaId ? 'Resultado retificado' : 'Resultado informado',
        {
          depois: novo,
        },
      );
      return novo;
    });
  }
  cancelar(id: string, { motivo, doseUsada = null }: CancelarInseminacao, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      const evento = await this.travar(tx, id);
      if (!evento) throw ausente();
      if (evento.canceladaEm) throw falha(409, 'JA_CANCELADA', 'Esta inseminação já foi cancelada.');
      const atual = evento.origem === 'ATUAL';
      if (atual && doseUsada === null)
        throw falha(400, 'DECISAO_DA_DOSE', 'Informe se a dose foi usada.', 'doseUsada');
      if (!atual && doseUsada !== null)
        throw falha(400, 'DECISAO_DA_DOSE', 'O registro histórico não consumiu dose.', 'doseUsada');
      const [parto] = await tx
        .select({ id: partos.id })
        .from(partos)
        .where(and(eq(partos.inseminacaoId, id), isNull(partos.canceladoEm)));
      if (parto)
        throw falha(
          409,
          'INSEMINACAO_COM_PARTO',
          'Um parto está ligado a esta inseminação. Cancele o parto antes.',
        );
      // Uma dose aplicada não volta ao botijão, mesmo que o registro seja cancelado.
      const devolucao =
        doseUsada === false ? await this.estoque.devolverDose(tx, id, motivo, req.ator) : null;
      const [depois] = await tx
        .update(inseminacoes)
        .set({
          canceladaEm: new Date(),
          canceladaPor: req.ator.id,
          cancelamentoMotivo: motivo,
          doseUsada,
        })
        .where(eq(inseminacoes.id, id))
        .returning();
      await auditar(tx, req.ator.id, 'inseminacoes', id, 'CANCELAMENTO', motivo, {
        antes: evento,
        depois,
        devolucaoId: devolucao?.id ?? null,
      });
      return {
        id,
        canceladaEm: depois.canceladaEm,
        doseUsada,
        devolucao: devolucao && {
          id: devolucao.id,
          variacao: devolucao.variacao,
          saldoApos: devolucao.saldoApos,
        },
      };
    });
  }
}
