import { Injectable } from '@nestjs/common';
import { Banco } from '../../../plataforma/banco';
import { falha, type Pedido } from '../../../plataforma/http';
import { idempotente } from '../../../plataforma/idempotencia';
import { auditar } from '../../auditoria/auditoria';
import { confirmarEscrita } from '../../identidade/usuarios.service';
import { ajusteDaContagem } from '../domain/regras-estoque';
import type { Conciliar } from '../dto';
import { LotesRepository } from '../repositories/lotes.repository';
import { MovimentacoesService } from './movimentacoes.service';

/** Encerra uma divergência com a contagem física. O histórico anterior permanece. */
@Injectable()
export class ConciliacaoService {
  constructor(
    private readonly banco: Banco,
    private readonly repositorio: LotesRepository,
    private readonly movimentacoes: MovimentacoesService,
  ) {}
  conciliar(loteId: string, dto: Conciliar, chave: string | undefined, req: Pedido) {
    const { contagem, motivo } = dto;
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      return idempotente(tx, req.ator.id, chave, ['conciliacao', loteId, contagem, motivo], async () => {
        const { saldo: saldoAnterior } = await this.repositorio.travar(tx, loteId);
        const somaMovimentos = await this.repositorio.somar(tx, loteId);
        if (somaMovimentos === saldoAnterior)
          throw falha(409, 'SEM_DIVERGENCIA', 'O saldo confere com o extrato. Use um ajuste.');
        const ajuste = ajusteDaContagem(contagem, somaMovimentos);
        if (ajuste)
          await this.movimentacoes.registrar(tx, loteId, { ...ajuste, motivo }, contagem, req.ator);
        else await this.repositorio.definirSaldo(tx, loteId, contagem);
        await auditar(tx, req.ator.id, 'lotes', loteId, 'CONCILIACAO', motivo, {
          saldoAnterior,
          somaMovimentos,
          contagem,
        });
        return { loteId, saldo: contagem, saldoAnterior, somaMovimentos };
      });
    });
  }
}
