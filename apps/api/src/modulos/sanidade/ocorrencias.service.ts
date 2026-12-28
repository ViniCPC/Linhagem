import { Injectable } from '@nestjs/common';
import { and, count, desc, eq } from 'drizzle-orm';
import { Banco } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { ocorrencias, usuarios } from '../../plataforma/schema';
import { auditar, correcoes } from '../auditoria/auditoria';
import { Pagina } from '../identidade/dto';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { CorrigirOcorrencia, NovaOcorrencia } from './dto';

/** Guarda o que foi informado. O sistema não interpreta o texto nem sugere conduta. */
@Injectable()
export class OcorrenciasService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
  ) {}
  async listar(animalId: string, q: Pagina) {
    await this.animais.ficha(animalId);
    const onde = eq(ocorrencias.animalId, animalId);
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select({
            id: ocorrencias.id,
            data: ocorrencias.data,
            tipo: ocorrencias.tipo,
            descricao: ocorrencias.descricao,
            categoria: ocorrencias.categoria,
            responsavel: ocorrencias.responsavel,
            autor: usuarios.nome,
            versao: ocorrencias.versao,
          })
          .from(ocorrencias)
          .innerJoin(usuarios, eq(ocorrencias.autorId, usuarios.id))
          .where(onde)
          .orderBy(desc(ocorrencias.data), desc(ocorrencias.id))
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(ocorrencias).where(onde);
        const rastro = await correcoes(
          tx,
          'ocorrencias',
          itens.map((i) => i.id),
        );
        return {
          itens: itens.map((i) => ({ ...i, correcoes: rastro.get(i.id) ?? [] })),
          total,
          pagina: q.pagina,
          limite: q.limite,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  incluir(animalId: string, dto: NovaOcorrencia, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.animais.conferirRegistro(tx, animalId, dto.data);
      const [nova] = await tx
        .insert(ocorrencias)
        .values({ ...dto, animalId, autorId: req.ator.id })
        .returning();
      await auditar(tx, req.ator.id, 'ocorrencias', nova.id, 'CADASTRO', 'Ocorrência informada', {
        depois: nova,
      });
      return nova;
    });
  }
  async corrigir(id: string, dto: CorrigirOcorrencia, req: Pedido) {
    const { versao, motivo, ...campos } = dto;
    if (Object.values(campos).every((v) => v === undefined))
      throw falha(400, 'ALTERACAO_VAZIA', 'Informe ao menos um campo para corrigir.');
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      const [lida] = await tx.select().from(ocorrencias).where(eq(ocorrencias.id, id));
      if (!lida) throw falha(404, 'OCORRENCIA_AUSENTE', 'Ocorrência não encontrada.');
      await this.animais.conferirRegistro(tx, lida.animalId, dto.data ?? lida.data, { novo: false });
      const [antes] = await tx.select().from(ocorrencias).where(eq(ocorrencias.id, id)).for('update');
      if (antes.versao !== versao)
        throw falha(409, 'VERSAO_DESATUALIZADA', 'A ocorrência foi alterada. Confira os dados atuais.');
      const [depois] = await tx
        .update(ocorrencias)
        .set({ ...campos, versao: versao + 1 })
        .where(and(eq(ocorrencias.id, id), eq(ocorrencias.versao, versao)))
        .returning();
      await auditar(tx, req.ator.id, 'ocorrencias', id, 'CORRECAO', motivo, { antes, depois });
      return depois;
    });
  }
}
