import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { Banco, violou, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { animais, lactacoes, lactacoesPendentes } from '../../plataforma/schema';
import { dataNaFazenda, somarDias } from '../../plataforma/tempo';
import { auditar, correcoes } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { comPendencia, emLactacao } from '../rebanho/lancamentos';
import { AbrirLactacao, CorrigirLactacao, DescartarPendencia, InformarPendencia } from './dto';

const sobreposto = () =>
  falha(
    409,
    'PERIODO_SOBREPOSTO',
    'O período se sobrepõe a outra lactação deste animal. Confira se há uma em aberto.',
    'inicio',
  );
function conferirIntervalo(inicio: string, fim: string | null) {
  if (fim === null) return;
  if (fim <= inicio)
    throw falha(400, 'INTERVALO_INVALIDO', 'O fim deve ser posterior ao início.', 'fim');
  // O fim é exclusivo. Se o último dia do período é hoje, o fim é amanhã.
  if (fim > somarDias(dataNaFazenda(), 1))
    throw falha(400, 'DATA_FUTURA', 'O fim não pode estar no futuro.', 'fim');
}
const pendenciaDe = (id: string) =>
  and(eq(lactacoesPendentes.animalId, id), isNull(lactacoesPendentes.resolvidaEm));

@Injectable()
export class LactacoesService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
  ) {}
  async listar(animalId: string) {
    await this.animais.ficha(animalId);
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select()
          .from(lactacoes)
          .where(eq(lactacoes.animalId, animalId))
          .orderBy(desc(lactacoes.inicio));
        const [pendente] = await tx.select().from(lactacoesPendentes).where(pendenciaDe(animalId));
        const rastro = await correcoes(
          tx,
          'lactacoes',
          itens.map((i) => i.id),
        );
        return {
          itens: itens.map((i) => ({ ...i, correcoes: rastro.get(i.id) ?? [] })),
          pendente: pendente ?? null,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  /** Conta animais ativos. As pendências ficam separadas dos períodos documentados. */
  resumo() {
    return this.banco.db.transaction(
      async (tx) => {
        const contar = async (filtro: SQL) => {
          const [{ total }] = await tx
            .select({ total: count() })
            .from(animais)
            .where(and(eq(animais.origem, 'REBANHO'), eq(animais.arquivado, false), filtro));
          return total;
        };
        return { documentadas: await contar(emLactacao()), pendentes: await contar(comPendencia) };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  abrir(animalId: string, dto: AbrirLactacao, req: Pedido) {
    const { inicio, fim = null } = dto;
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.animais.conferirRegistro(tx, animalId, inicio, { femea: true });
      conferirIntervalo(inicio, fim);
      const [nova] = await tx
        .insert(lactacoes)
        .values({ animalId, inicio, fim })
        .onConflictDoNothing()
        .returning();
      if (!nova) throw sobreposto();
      await auditar(tx, req.ator.id, 'lactacoes', nova.id, 'CADASTRO', 'Período informado', {
        depois: nova,
      });
      if (fim === null) await this.resolver(tx, animalId, req, 'Período aberto com início conhecido');
      return nova;
    });
  }
  corrigir(id: string, dto: CorrigirLactacao, req: Pedido) {
    if (dto.inicio === undefined && dto.fim === undefined)
      throw falha(400, 'ALTERACAO_VAZIA', 'Informe o início ou o fim.');
    return this.banco.db
      .transaction(async (tx) => {
        await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
        const [lida] = await tx.select().from(lactacoes).where(eq(lactacoes.id, id));
        if (!lida) throw falha(404, 'LACTACAO_AUSENTE', 'Lactação não encontrada.');
        const inicio = dto.inicio ?? lida.inicio;
        await this.animais.conferirRegistro(tx, lida.animalId, inicio, { femea: true, novo: false });
        const [atual] = await tx.select().from(lactacoes).where(eq(lactacoes.id, id)).for('update');
        if (atual.versao !== dto.versao)
          throw falha(409, 'VERSAO_DESATUALIZADA', 'O período foi alterado. Confira os dados atuais.');
        // Fechar um período em aberto faz parte da rotina. As demais mudanças são correções.
        const fechamento = atual.fim === null && !!dto.fim && inicio === atual.inicio;
        if (!fechamento) await confirmarEscrita(tx, req, ['ADMIN']);
        const fim = dto.fim === undefined ? atual.fim : dto.fim;
        conferirIntervalo(inicio, fim);
        const [nova] = await tx
          .update(lactacoes)
          .set({ inicio, fim, versao: atual.versao + 1 })
          .where(and(eq(lactacoes.id, id), eq(lactacoes.versao, dto.versao)))
          .returning();
        await auditar(tx, req.ator.id, 'lactacoes', id, 'CORRECAO', dto.motivo, {
          antes: atual,
          depois: nova,
        });
        if (fim === null) await this.resolver(tx, atual.animalId, req, dto.motivo);
        return nova;
      })
      .catch((erro: unknown) => {
        throw violou(erro, 'lactacoes_sem_sobreposicao') ? sobreposto() : erro;
      });
  }
  informarPendencia(animalId: string, dto: InformarPendencia, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.animais.conferirRegistro(tx, animalId, dto.data, { femea: true });
      const [aberta] = await tx
        .select({ id: lactacoes.id })
        .from(lactacoes)
        .where(and(eq(lactacoes.animalId, animalId), isNull(lactacoes.fim)));
      if (aberta)
        throw falha(409, 'LACTACAO_ABERTA', 'Este animal já tem uma lactação em aberto documentada.');
      const [nova] = await tx
        .insert(lactacoesPendentes)
        .values({ animalId, informadaEm: dto.data, fonte: dto.fonte })
        .onConflictDoNothing()
        .returning();
      if (!nova) throw falha(409, 'PENDENCIA_EXISTENTE', 'A ficha já está marcada para revisão.');
      await auditar(tx, req.ator.id, 'lactacoes_pendentes', nova.id, 'CADASTRO', dto.fonte, {
        depois: nova,
      });
      return nova;
    });
  }
  descartarPendencia(animalId: string, dto: DescartarPendencia, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      const resolvida = await this.resolver(tx, animalId, req, dto.motivo);
      if (!resolvida) throw falha(404, 'PENDENCIA_AUSENTE', 'Não há confirmação pendente nesta ficha.');
      return resolvida;
    });
  }
  private async resolver(tx: Transacao, animalId: string, req: Pedido, motivo: string) {
    const [resolvida] = await tx
      .update(lactacoesPendentes)
      .set({ resolvidaEm: sql`now()` })
      .where(pendenciaDe(animalId))
      .returning();
    if (resolvida)
      await auditar(tx, req.ator.id, 'lactacoes_pendentes', resolvida.id, 'RESOLUCAO', motivo, {
        depois: resolvida,
      });
    return resolvida;
  }
}
