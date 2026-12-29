import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Banco, violou, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { animais, inseminacoes, partos, partosCrias, touros, usuarios } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { NascimentosService } from '../rebanho/nascimentos.service';
import { BuscarPartos, CancelarParto, NovoParto } from './dto';
import { conferirPeriodo, InseminacoesService } from './inseminacoes.service';

const formatar = (data: string) => data.split('-').reverse().join('/');

@Injectable()
export class PartosService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
    private readonly nascimentos: NascimentosService,
    private readonly inseminacoes: InseminacoesService,
  ) {}
  async listar(q: BuscarPartos) {
    conferirPeriodo(q);
    const onde = and(
      q.maeId ? eq(partos.maeId, q.maeId) : undefined,
      q.de ? gte(partos.data, q.de) : undefined,
      q.ate ? lte(partos.data, q.ate) : undefined,
    );
    const mae = alias(animais, 'mae'),
      pai = alias(animais, 'pai'),
      autor = alias(usuarios, 'autor'),
      cancelador = alias(usuarios, 'cancelador');
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select({
            id: partos.id,
            data: partos.data,
            mae: { id: mae.id, brinco: mae.brinco, nome: mae.nome },
            inseminacao: { id: inseminacoes.id, data: inseminacoes.data, origem: inseminacoes.origem },
            touro: { animalId: pai.id, brinco: pai.brinco, nome: pai.nome },
            paiConfirmado: partos.paiConfirmado,
            observacao: partos.observacao,
            autor: autor.nome,
            criadoEm: partos.criadoEm,
            canceladoEm: partos.canceladoEm,
            canceladoPor: cancelador.nome,
            cancelamentoMotivo: partos.cancelamentoMotivo,
          })
          .from(partos)
          .innerJoin(mae, eq(partos.maeId, mae.id))
          .innerJoin(autor, eq(partos.autorId, autor.id))
          .leftJoin(cancelador, eq(partos.canceladoPor, cancelador.id))
          .leftJoin(inseminacoes, eq(partos.inseminacaoId, inseminacoes.id))
          .leftJoin(touros, eq(inseminacoes.touroId, touros.id))
          .leftJoin(pai, eq(touros.animalId, pai.id))
          .where(onde)
          .orderBy(desc(partos.data), desc(partos.id))
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(partos).where(onde);
        const ids = itens.map((p) => p.id);
        const crias = ids.length
          ? await tx
              .select({
                partoId: partosCrias.partoId,
                id: animais.id,
                brinco: animais.brinco,
                nome: animais.nome,
                sexo: animais.sexo,
              })
              .from(partosCrias)
              .innerJoin(animais, eq(partosCrias.animalId, animais.id))
              .where(inArray(partosCrias.partoId, ids))
              .orderBy(asc(animais.brinco))
          : [];
        return {
          itens: itens.map((p) => ({
            ...p,
            crias: crias.filter((c) => c.partoId === p.id).map(({ partoId: _, ...c }) => c),
          })),
          total,
          pagina: q.pagina,
          limite: q.limite,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async registrar(dto: NovoParto, req: Pedido) {
    const { maeId, data, criaIds, paiConfirmado, inseminacaoId = null, observacao = null } = dto;
    try {
      return await this.banco.db.transaction(async (tx) => {
        await this.nascimentos.travar(tx);
        await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
        await this.animais.conferirRegistro(tx, maeId, data, { femea: true });
        const evento = inseminacaoId ? await this.conferirEvento(tx, inseminacaoId, dto) : null;
        const paiId = paiConfirmado ? await this.confirmarPai(tx, evento?.touroId ?? null) : null;
        const [novo] = await tx
          .insert(partos)
          .values({ maeId, data, inseminacaoId, paiConfirmado, observacao, autorId: req.ator.id })
          .returning();
        const fonte =
          `Parto de ${formatar(data)}` +
          (paiId
            ? `, pai confirmado pela inseminação${evento?.data ? ' de ' + formatar(evento.data) : ''}`
            : '');
        for (const animalId of criaIds) {
          const anterior = await this.nascimentos.vincular(
            tx,
            animalId,
            { maeId, paiId, data, fonte },
            req.ator.id,
          );
          await tx.insert(partosCrias).values({ partoId: novo.id, animalId, anterior });
        }
        await auditar(tx, req.ator.id, 'partos', novo.id, 'CADASTRO', 'Parto registrado', {
          depois: novo,
          criaIds,
        });
        return { ...novo, criaIds };
      });
    } catch (erro) {
      if (violou(erro, 'partos_mae_dia_idx'))
        throw falha(409, 'PARTO_REPETIDO', 'Esta mãe já tem um parto nesta data.', 'data');
      if (violou(erro, 'partos_inseminacao_idx'))
        throw falha(
          409,
          'INSEMINACAO_COM_PARTO',
          'Esta inseminação já está ligada a outro parto.',
          'inseminacaoId',
        );
      if (violou(erro, 'partos_crias_animal_idx'))
        throw falha(409, 'CRIA_COM_PARTO', 'Uma das crias já pertence a outro parto.', 'criaIds');
      throw erro;
    }
  }
  private async conferirEvento(tx: Transacao, id: string, { maeId, data }: NovoParto) {
    const evento = await this.inseminacoes.travar(tx, id);
    if (!evento)
      throw falha(400, 'REFERENCIA_AUSENTE', 'Escolha uma inseminação registrada.', 'inseminacaoId');
    if (evento.matrizId !== maeId)
      throw falha(
        409,
        'MATRIZ_DIVERGENTE',
        'A inseminação pertence a outra matriz. Confira a mãe do parto.',
        'inseminacaoId',
      );
    if (evento.canceladaEm)
      throw falha(409, 'INSEMINACAO_CANCELADA', 'Esta inseminação foi cancelada.', 'inseminacaoId');
    if (evento.data && data < evento.data)
      throw falha(400, 'DATA_ANTES_INSEMINACAO', 'O parto é anterior à inseminação.', 'data');
    return evento;
  }
  /** O vínculo com a inseminação não define o pai. É preciso confirmar, e o touro ser conhecido. */
  private async confirmarPai(tx: Transacao, touroId: string | null) {
    const [touro] = touroId
      ? await tx.select({ animalId: touros.animalId }).from(touros).where(eq(touros.id, touroId))
      : [];
    if (!touro)
      throw falha(
        400,
        'PAI_NAO_IDENTIFICADO',
        'Escolha uma inseminação com touro conhecido para confirmar o pai.',
        'paiConfirmado',
      );
    return touro.animalId;
  }
  cancelar(id: string, { motivo }: CancelarParto, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await this.nascimentos.travar(tx);
      await confirmarEscrita(tx, req, ['ADMIN']);
      const [antes] = await tx.select().from(partos).where(eq(partos.id, id)).for('update');
      if (!antes) throw falha(404, 'PARTO_AUSENTE', 'Parto não encontrado.');
      if (antes.canceladoEm) throw falha(409, 'JA_CANCELADO', 'Este parto já foi cancelado.');
      const [depois] = await tx
        .update(partos)
        .set({ canceladoEm: new Date(), canceladoPor: req.ator.id, cancelamentoMotivo: motivo })
        .where(eq(partos.id, id))
        .returning();
      const crias = await tx
        .update(partosCrias)
        .set({ vigente: false })
        .where(eq(partosCrias.partoId, id))
        .returning();
      const evento = antes.paiConfirmado
        ? await this.inseminacoes.travar(tx, antes.inseminacaoId!)
        : null;
      const paiId = evento ? await this.confirmarPai(tx, evento.touroId) : null;
      for (const { animalId, anterior } of crias)
        await this.nascimentos.desvincular(tx, animalId, { anterior, paiId, motivo }, req.ator.id);
      await auditar(tx, req.ator.id, 'partos', id, 'CANCELAMENTO', motivo, { antes, depois });
      return { id, canceladoEm: depois.canceladoEm, criaIds: crias.map((c) => c.animalId) };
    });
  }
}
