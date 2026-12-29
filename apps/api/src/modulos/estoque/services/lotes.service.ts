import { Injectable } from '@nestjs/common';
import { Banco, violou, type Transacao } from '../../../plataforma/banco';
import { falha, type Pedido } from '../../../plataforma/http';
import { auditar, correcoes } from '../../auditoria/auditoria';
import { confirmarEscrita } from '../../identidade/usuarios.service';
import { conferirCusto } from '../domain/regras-estoque';
import type { AlterarLote, ListarLotes, NovoLote } from '../dto';
import { LotesRepository } from '../repositories/lotes.repository';

const leitura = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
const loteRepetido = () =>
  falha(409, 'LOTE_EXISTENTE', 'Já existe este código para o mesmo touro e fornecedor.', 'codigo');
const referenciaAusente = (campo: 'touroId' | 'fornecedorId') =>
  falha(400, 'REFERENCIA_AUSENTE', 'Escolha um cadastro existente.', campo);

/** Cadastro e consulta dos lotes. O saldo só muda por um movimento. */
@Injectable()
export class LotesService {
  constructor(
    private readonly banco: Banco,
    private readonly repositorio: LotesRepository,
  ) {}
  listar(q: ListarLotes) {
    return this.banco.db.transaction(
      async (tx) => ({
        ...(await this.repositorio.listar(tx, q)),
        pagina: q.pagina,
        limite: q.limite,
      }),
      leitura,
    );
  }
  detalhar(id: string) {
    return this.banco.db.transaction(async (tx) => {
      const lote = await this.repositorio.detalhar(tx, id);
      const { soma, ...totais } = await this.repositorio.totaisDoExtrato(tx, id);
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
    if (touroId && !(await this.repositorio.existeTouro(tx, touroId)))
      throw referenciaAusente('touroId');
    if (fornecedorId && !(await this.repositorio.existeFornecedor(tx, fornecedorId)))
      throw referenciaAusente('fornecedorId');
  }
  async criar(dto: NovoLote, req: Pedido) {
    const custoCentavos = conferirCusto(dto.custoSituacao, dto.custoCentavos);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.conferirReferencias(tx, dto.touroId, dto.fornecedorId);
      const novo = await this.repositorio.inserir(tx, { ...dto, custoCentavos });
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
        const antes = await this.repositorio.travar(tx, id);
        if (antes.versao !== versao)
          throw falha(409, 'VERSAO_DESATUALIZADA', 'O lote foi alterado. Confira os dados atuais.');
        const { touroId, fornecedorId } = campos;
        const outroTouro = touroId && touroId !== antes.touroId;
        if (outroTouro || (fornecedorId && fornecedorId !== antes.fornecedorId)) {
          if (await this.repositorio.temMovimento(tx, id))
            throw falha(
              409,
              'LOTE_COM_MOVIMENTO',
              'Touro e fornecedor não mudam depois da primeira entrada.',
              outroTouro ? 'touroId' : 'fornecedorId',
            );
          await this.conferirReferencias(tx, touroId, fornecedorId);
        }
        const depois = await this.repositorio.alterar(tx, id, versao, { ...campos, ...custo });
        await auditar(tx, req.ator.id, 'lotes', id, 'CORRECAO', motivo, { antes, depois });
        return depois;
      })
      .catch((erro: unknown) => {
        throw violou(erro, 'lotes_codigo_idx') ? loteRepetido() : erro;
      });
  }
}
