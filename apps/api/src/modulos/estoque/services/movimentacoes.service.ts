import { Injectable } from '@nestjs/common';
import { Banco, type Transacao } from '../../../plataforma/banco';
import { falha, type Pedido } from '../../../plataforma/http';
import { idempotente } from '../../../plataforma/idempotencia';
import type { TipoMovimento } from '../../../plataforma/schema';
import { auditar } from '../../auditoria/auditoria';
import type { Pagina } from '../../identidade/dto';
import { confirmarEscrita } from '../../identidade/usuarios.service';
import {
  calcularSaldo,
  conferirEstorno,
  conferirExtrato,
  ehAjuste,
  variacaoDe,
} from '../domain/regras-estoque';
import type { Estornar, NovoMovimento } from '../dto';
import { LotesRepository, type Movimento } from '../repositories/lotes.repository';

type NovaVariacao = Pick<Movimento, 'tipo' | 'variacao' | 'motivo'> &
  Partial<Pick<Movimento, 'estornaId' | 'inseminacaoId'>>;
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

/** Extrato, lançamentos e estornos. Todo movimento grava o saldo na mesma transação. */
@Injectable()
export class MovimentacoesService {
  constructor(
    private readonly banco: Banco,
    private readonly repositorio: LotesRepository,
  ) {}
  extrato(loteId: string, q: Pagina) {
    return this.banco.db.transaction(
      async (tx) => {
        const { linhas, total } = await this.repositorio.extrato(tx, loteId, q);
        return {
          itens: linhas.map(({ movimento, autor, ...vinculos }) => ({
            ...apresentar(movimento, autor),
            ...vinculos,
          })),
          total,
          pagina: q.pagina,
          limite: q.limite,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  lancar(loteId: string, dto: NovoMovimento, chave: string | undefined, req: Pedido) {
    const { tipo, quantidade, motivo } = dto;
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ehAjuste(tipo) ? ['ADMIN'] : ['ADMIN', 'OPERADOR']);
      return idempotente(tx, req.ator.id, chave, ['movimento', loteId, tipo, quantidade, motivo], () =>
        this.movimentar(tx, loteId, { tipo, variacao: variacaoDe(tipo, quantidade), motivo }, req.ator),
      );
    });
  }
  estornar(id: string, dto: Estornar, chave: string | undefined, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      return idempotente(tx, req.ator.id, chave, ['estorno', id, dto.motivo], async () => {
        const original = await this.repositorio.movimento(tx, id);
        if (!original) throw falha(404, 'MOVIMENTO_AUSENTE', 'Movimento não encontrado.');
        conferirEstorno(original);
        return this.reverter(tx, original, dto.motivo, req.ator);
      });
    });
  }
  /**
   * Trava e identifica o lote citado por outro módulo. A trava precisa vir antes de gravar um
   * registro que aponte para o lote. Na ordem inversa, duas transações esperariam uma pela outra.
   */
  async reservar(tx: Transacao, loteId: string) {
    const lote = await this.repositorio.procurarTravando(tx, loteId);
    if (!lote) throw falha(400, 'REFERENCIA_AUSENTE', 'Escolha um cadastro existente.', 'loteId');
    if (!lote.ativo) throw falha(409, 'LOTE_INATIVO', 'Este lote está inativo.', 'loteId');
    return { touroId: lote.touroId, codigo: lote.codigo };
  }
  /**
   * Grava movimento e saldo na transação recebida. Outros módulos usam este método
   * para que a baixa e o registro que a motivou sejam gravados juntos.
   */
  async movimentar(tx: Transacao, loteId: string, dados: NovaVariacao, ator: Pedido['ator']) {
    const { saldo } = await this.repositorio.travar(tx, loteId);
    if (dados.variacao < 0) conferirExtrato(saldo, await this.repositorio.somar(tx, loteId));
    return this.registrar(tx, loteId, dados, calcularSaldo(saldo, dados.variacao), ator);
  }
  /** Grava sem conferir o saldo. Só para quem já travou o lote e decidiu o saldo final. */
  async registrar(
    tx: Transacao,
    loteId: string,
    dados: NovaVariacao,
    saldoApos: number,
    ator: Pedido['ator'],
  ) {
    const novo = await this.repositorio.inserirMovimento(tx, {
      ...dados,
      loteId,
      saldoApos,
      autorId: ator.id,
    });
    await this.repositorio.definirSaldo(tx, loteId, saldoApos);
    await auditar(tx, ator.id, 'movimentos', novo.id, dados.tipo, dados.motivo, { depois: novo });
    return apresentar(novo, ator.nome);
  }
  /** Devolve ao lote a dose baixada por uma inseminação. */
  async devolverDose(tx: Transacao, inseminacaoId: string, motivo: string, ator: Pedido['ator']) {
    const baixa = await this.repositorio.baixaDaInseminacao(tx, inseminacaoId);
    if (!baixa) throw falha(409, 'BAIXA_AUSENTE', 'Esta inseminação não tem baixa no estoque.');
    return this.reverter(tx, baixa, motivo, ator);
  }
  private async reverter(tx: Transacao, original: Movimento, motivo: string, ator: Pedido['ator']) {
    await this.repositorio.travar(tx, original.loteId);
    if (await this.repositorio.temEstorno(tx, original.id))
      throw falha(409, 'JA_ESTORNADO', 'Este movimento já foi estornado.');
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
}
