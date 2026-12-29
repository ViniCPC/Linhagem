import { Injectable } from '@nestjs/common';
import { and, between, count, desc, eq, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { Banco, violou } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { coletasTanque, producoes, usuarios } from '../../plataforma/schema';
import { dataNaFazenda, somarDias } from '../../plataforma/tempo';
import { auditar, correcoes } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { CorrigirProducao, CorrigirTanque, LancarProducao, LancarTanque, Periodo } from './dto';

export function totaisDeLeite(litros: SQLWrapper) {
  return {
    totalLitros: sql<string>`coalesce(sum(${litros}), 0.00)::text`,
    mediaLitros: sql<string | null>`trim_scale(avg(${litros}))::text`,
    diasMedidos: count(),
  };
}
const repetida = (mensagem: string) => falha(409, 'DIA_JA_LANCADO', mensagem, 'data');
const diaDoAnimal = () => repetida('Este animal já tem um total nesta data. Corrija o lançamento.');
const diaDoTanque = () => repetida('O tanque já tem um total nesta data. Corrija o lançamento.');
const ausente = () => falha(404, 'LANCAMENTO_AUSENTE', 'Lançamento não encontrado.');
function conferirVersao(atual: number, lida: number) {
  if (atual !== lida)
    throw falha(409, 'VERSAO_DESATUALIZADA', 'O lançamento foi alterado. Confira os dados atuais.');
}
function conferirAlteracao(dto: CorrigirProducao | CorrigirTanque) {
  if (dto.data === undefined && dto.litros === undefined)
    throw falha(400, 'ALTERACAO_VAZIA', 'Informe os litros ou a data.');
}
function recusarFuturo(data?: string) {
  if (data && data > dataNaFazenda())
    throw falha(400, 'DATA_FUTURA', 'A data não pode estar no futuro.', 'data');
}

/** Datas inclusivas. Sem informação, usa os últimos 30 dias. */
export function resolverPeriodo(q: Periodo) {
  const ate = q.ate ?? dataNaFazenda();
  const de = q.de ?? somarDias(ate, -29);
  if (de > ate) throw falha(400, 'INTERVALO_INVALIDO', 'A data inicial deve vir antes da final.', 'de');
  if (somarDias(de, 366) <= ate)
    throw falha(400, 'INTERVALO_GRANDE', 'Consulte até 366 dias por vez.', 'de');
  return { de, ate };
}
/** Leite individual e tanque usam tabelas e consultas separadas. Nenhum total cruza os dois. */
@Injectable()
export class MedicoesService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
  ) {}
  async producoes(animalId: string, q: Periodo) {
    await this.animais.ficha(animalId);
    return this.consultar(producoes, 'producoes', q, eq(producoes.animalId, animalId));
  }
  tanque(q: Periodo) {
    return this.consultar(coletasTanque, 'coletas_tanque', q);
  }
  private consultar(
    tabela: typeof producoes | typeof coletasTanque,
    entidade: string,
    q: Periodo,
    filtro?: SQL,
  ) {
    const { de, ate } = resolverPeriodo(q);
    const onde = and(filtro, between(tabela.data, de, ate));
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select({
            id: tabela.id,
            data: tabela.data,
            litros: tabela.litros,
            origem: tabela.origem,
            autor: usuarios.nome,
            versao: tabela.versao,
          })
          .from(tabela)
          .innerJoin(usuarios, eq(tabela.autorId, usuarios.id))
          .where(onde)
          .orderBy(desc(tabela.data));
        // O banco soma em decimal. Dias sem lançamento ficam fora do denominador.
        const [totais] = await tx.select(totaisDeLeite(tabela.litros)).from(tabela).where(onde);
        const rastro = await correcoes(
          tx,
          entidade,
          itens.map((i) => i.id),
        );
        return {
          de,
          ate,
          ...totais,
          itens: itens.map((i) => ({ ...i, correcoes: rastro.get(i.id) ?? [] })),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  lancarProducao(animalId: string, dto: LancarProducao, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      await this.animais.conferirRegistro(tx, animalId, dto.data, { femea: true });
      const [nova] = await tx
        .insert(producoes)
        .values({ ...dto, animalId, autorId: req.ator.id })
        .onConflictDoNothing()
        .returning();
      if (!nova) throw diaDoAnimal();
      await auditar(tx, req.ator.id, 'producoes', nova.id, 'CADASTRO', 'Total diário informado', {
        depois: nova,
      });
      return nova;
    });
  }
  corrigirProducao(id: string, dto: CorrigirProducao, req: Pedido) {
    conferirAlteracao(dto);
    return this.banco.db
      .transaction(async (tx) => {
        await confirmarEscrita(tx, req, ['ADMIN']);
        const [lida] = await tx.select().from(producoes).where(eq(producoes.id, id));
        if (!lida) throw ausente();
        await this.animais.conferirRegistro(tx, lida.animalId, dto.data ?? lida.data, {
          femea: true,
          novo: false,
        });
        const [antes] = await tx.select().from(producoes).where(eq(producoes.id, id)).for('update');
        conferirVersao(antes.versao, dto.versao);
        const [depois] = await tx
          .update(producoes)
          .set({ data: dto.data, litros: dto.litros, versao: antes.versao + 1 })
          .where(and(eq(producoes.id, id), eq(producoes.versao, dto.versao)))
          .returning();
        await auditar(tx, req.ator.id, 'producoes', id, 'CORRECAO', dto.motivo, { antes, depois });
        return depois;
      })
      .catch((erro: unknown) => {
        throw violou(erro, 'producoes_animal_dia_idx') ? diaDoAnimal() : erro;
      });
  }
  async lancarTanque(dto: LancarTanque, req: Pedido) {
    recusarFuturo(dto.data);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      const [nova] = await tx
        .insert(coletasTanque)
        .values({ ...dto, autorId: req.ator.id })
        .onConflictDoNothing()
        .returning();
      if (!nova) throw diaDoTanque();
      await auditar(tx, req.ator.id, 'coletas_tanque', nova.id, 'CADASTRO', 'Total coletivo informado', {
        depois: nova,
      });
      return nova;
    });
  }
  async corrigirTanque(id: string, dto: CorrigirTanque, req: Pedido) {
    conferirAlteracao(dto);
    recusarFuturo(dto.data);
    return this.banco.db
      .transaction(async (tx) => {
        await confirmarEscrita(tx, req, ['ADMIN']);
        const [antes] = await tx
          .select()
          .from(coletasTanque)
          .where(eq(coletasTanque.id, id))
          .for('update');
        if (!antes) throw ausente();
        conferirVersao(antes.versao, dto.versao);
        const [depois] = await tx
          .update(coletasTanque)
          .set({ data: dto.data, litros: dto.litros, versao: antes.versao + 1 })
          .where(and(eq(coletasTanque.id, id), eq(coletasTanque.versao, dto.versao)))
          .returning();
        await auditar(tx, req.ator.id, 'coletas_tanque', id, 'CORRECAO', dto.motivo, { antes, depois });
        return depois;
      })
      .catch((erro: unknown) => {
        throw violou(erro, 'coletas_tanque_dia_idx') ? diaDoTanque() : erro;
      });
  }
}
