import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { createHash } from 'node:crypto';
import { Banco, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { importacoes } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService, nascimentoFuturo } from '../rebanho/animais.service';
import { CriarAnimal, normalizarBrinco } from '../rebanho/dto';
import { lerCsv, type Coluna, type LinhaLida, type Valores } from './csv';

export type ErroCelula = { campo: Coluna | 'linha'; mensagem: string };
export type LinhaPrevia = {
  linha: number;
  valores: Valores;
  erros: ErroCelula[];
  animalId?: string;
};
type Importacao = typeof importacoes.$inferSelect;
const mensagens: Record<string, string> = {
  brinco: 'Informe um brinco de até 40 caracteres.',
  nome: 'Use até 120 caracteres.',
  sexo: 'Use F, M ou deixe vazio.',
  nascimento: 'Use uma data existente no formato AAAA-MM-DD.',
  raca: 'Use HOLANDESA ou deixe vazio.',
};
const ficha = (v: Valores) =>
  plainToInstance(CriarAnimal, {
    brinco: v.brinco,
    nome: v.nome || null,
    sexo: v.sexo || null,
    nascimento: v.nascimento || null,
    raca: v.raca || null,
  });
const mudou = () =>
  falha(
    409,
    'REBANHO_ALTERADO',
    'O rebanho mudou depois desta prévia e nenhuma ficha foi criada. Envie o arquivo novamente.',
  );

@Injectable()
export class ImportacoesService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
  ) {}
  /** Aplica as regras do cadastro a cada linha, sem escrever em animais. */
  private async validar(
    tx: Transacao,
    linhas: Pick<LinhaLida, 'linha' | 'valores'>[],
    divergentes: ReadonlySet<number> = new Set(),
  ): Promise<LinhaPrevia[]> {
    const porBrinco = new Map<string, number[]>();
    for (const { linha, valores } of linhas) {
      const b = normalizarBrinco(valores.brinco);
      if (b) porBrinco.set(b, [...(porBrinco.get(b) ?? []), linha]);
    }
    const existentes = await this.animais.brincosEmUso(tx, [...porBrinco.keys()]);
    return linhas.map(({ linha, valores: lidos }) => {
      const valores = { ...lidos, brinco: normalizarBrinco(lidos.brinco) };
      const dto = ficha(valores);
      const erros: ErroCelula[] = validateSync(dto).map((e) => ({
        campo: e.property as Coluna,
        mensagem: mensagens[e.property],
      }));
      if (divergentes.has(linha))
        erros.push({ campo: 'linha', mensagem: 'A quantidade de colunas difere do cabeçalho.' });
      if (!erros.some((e) => e.campo === 'nascimento') && nascimentoFuturo(dto.nascimento))
        erros.push({ campo: 'nascimento', mensagem: 'O nascimento não pode estar no futuro.' });
      const repetidas = porBrinco.get(valores.brinco) ?? [];
      if (repetidas.length > 1) {
        const outras = repetidas.filter((l) => l !== linha);
        erros.push({
          campo: 'brinco',
          mensagem: `Brinco repetido no arquivo. Confira também a linha ${outras.slice(0, 5).join(', ')}.`,
        });
      }
      if (existentes.has(valores.brinco))
        erros.push({ campo: 'brinco', mensagem: 'Já existe uma ficha com este brinco.' });
      return { linha, valores, erros };
    });
  }
  private apresentar(i: Importacao) {
    const comErro = i.linhas.filter((l) => l.erros.length).length;
    return {
      id: i.id,
      arquivo: i.arquivo,
      resumo: i.resumo,
      situacao: i.confirmadaEm
        ? 'CONFIRMADA'
        : i.expiraEm.getTime() <= Date.now()
          ? 'EXPIRADA'
          : 'PREVIA',
      criadaEm: i.criadaEm,
      expiraEm: i.expiraEm,
      confirmadaEm: i.confirmadaEm,
      total: i.linhas.length,
      validas: i.linhas.length - comErro,
      comErro,
      linhas: i.linhas,
    };
  }
  async previa(conteudo: unknown, arquivo: string, req: Pedido) {
    const lidas = lerCsv(conteudo);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      // Prévias abandonadas saem depois de uma semana. Recibos permanecem.
      await tx
        .delete(importacoes)
        .where(
          and(isNull(importacoes.confirmadaEm), sql`${importacoes.expiraEm}<now()-interval '7 days'`),
        );
      const linhas = await this.validar(
        tx,
        lidas,
        new Set(lidas.filter((l) => l.colunasDivergentes).map((l) => l.linha)),
      );
      const [nova] = await tx
        .insert(importacoes)
        .values({
          usuarioId: req.ator.id,
          arquivo,
          resumo: createHash('sha256')
            .update(conteudo as Buffer)
            .digest('hex'),
          linhas,
          expiraEm: sql`now()+interval '1 hour'`,
        })
        .returning();
      return this.apresentar(nova);
    });
  }
  private doUsuario(id: string, req: Pedido) {
    return and(eq(importacoes.id, id), eq(importacoes.usuarioId, req.ator.id));
  }
  async consultar(id: string, req: Pedido) {
    const [i] = await this.banco.db.select().from(importacoes).where(this.doUsuario(id, req));
    if (!i) throw falha(404, 'IMPORTACAO_AUSENTE', 'Importação não encontrada.');
    return this.apresentar(i);
  }
  confirmar(id: string, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      // A segunda confirmação espera aqui e recebe o recibo da primeira.
      const [i] = await tx.select().from(importacoes).where(this.doUsuario(id, req)).for('update');
      if (!i) throw falha(404, 'IMPORTACAO_AUSENTE', 'Importação não encontrada.');
      if (i.confirmadaEm) return this.apresentar(i);
      const previa = this.apresentar(i);
      if (previa.situacao === 'EXPIRADA')
        throw falha(409, 'PREVIA_EXPIRADA', 'A prévia expirou. Envie o arquivo novamente.');
      if (previa.comErro)
        throw falha(409, 'PREVIA_COM_ERROS', 'Corrija o arquivo e envie uma nova prévia.');
      const linhas = await this.validar(tx, i.linhas);
      if (linhas.some((l) => l.erros.length)) throw mudou();
      const criados = await this.animais.inserir(
        tx,
        linhas.map((l) => ({ dto: ficha(l.valores), detalhes: { importacaoId: id, linha: l.linha } })),
        req.ator.id,
        'Importação de arquivo',
      );
      if (criados.length !== linhas.length) throw mudou();
      const ids = new Map(criados.map((a) => [a.brinco, a.id]));
      const [recibo] = await tx
        .update(importacoes)
        .set({
          confirmadaEm: sql`now()`,
          linhas: linhas.map((l) => ({ ...l, animalId: ids.get(l.valores.brinco) })),
        })
        .where(eq(importacoes.id, id))
        .returning();
      await auditar(tx, req.ator.id, 'importacoes', id, 'CONFIRMACAO', 'Importação de arquivo', {
        resumo: i.resumo,
        fichas: criados.length,
      });
      return this.apresentar(recibo);
    });
  }
}
