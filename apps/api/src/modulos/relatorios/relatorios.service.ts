import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { Banco, type Transacao } from '../../plataforma/banco';
import { falha, validacao, type Pedido } from '../../plataforma/http';
import { dataNaFazenda } from '../../plataforma/tempo';
import { auditar } from '../auditoria/auditoria';
import { Pagina } from '../identidade/dto';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { resolverPeriodo } from '../producao/medicoes.service';
import { indicadoresLactacao } from '../rebanho/animais.service';
import { escreverCsv, type Linha } from './csv';
import { relatorios, type Coluna, type Relatorio, type TipoRelatorio } from './definicoes';
import type { FiltroPainel } from './dto';

const limiteLinhas = 100000;
const leitura = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
type Total = Coluna & { valor: string | number | null };
type Consulta = { tipo: TipoRelatorio; filtros: Record<string, string> };

/** Lê várias tabelas e não escreve nelas. A exportação grava apenas a auditoria. */
@Injectable()
export class RelatoriosService {
  constructor(private readonly banco: Banco) {}
  private async preparar(tipo: string, filtros: object) {
    if (!Object.hasOwn(relatorios, tipo))
      throw falha(404, 'RELATORIO_AUSENTE', 'Relatório não encontrado.');
    const definicao = relatorios[tipo as TipoRelatorio] as unknown as Relatorio<Pagina>;
    const q: Pagina = await validacao.transform(filtros, { type: 'query', metatype: definicao.filtro });
    definicao.preparar?.(q);
    const { pagina, limite, ...aplicados } = q;
    return { definicao, q, pagina, limite, aplicados };
  }
  private async linhas(
    tx: Transacao,
    definicao: Relatorio<Pagina>,
    q: Pagina,
    limite: number,
    salto = 0,
  ) {
    const { rows } = await tx.execute<Linha>(
      sql`select * from (${definicao.fonte(q)}) r order by ${definicao.ordem(q)} limit ${limite} offset ${salto}`,
    );
    return rows;
  }
  private async somar(tx: Transacao, definicao: Relatorio<Pagina>, q: Pagina) {
    const medidas = definicao.totais(q);
    const campos = medidas.map((m) => sql`${m.valor} as ${sql.identifier(m.campo)}`);
    const {
      rows: [soma],
    } = await tx.execute<Linha>(
      sql`select count(*)::int as total, ${sql.join(campos, sql`, `)} from (${definicao.fonte(q)}) r`,
    );
    return {
      total: soma.total as number,
      totais: medidas.map(({ valor: _, ...c }): Total => ({ ...c, valor: soma[c.campo] })),
    };
  }
  async consultar(tipo: string, filtros: object) {
    const { definicao, q, pagina, limite, aplicados } = await this.preparar(tipo, filtros);
    return this.banco.db.transaction(async (tx) => {
      const itens = await this.linhas(tx, definicao, q, limite, (pagina - 1) * limite);
      return {
        tipo,
        referencia: dataNaFazenda(),
        filtros: aplicados,
        colunas: definicao.colunas(q),
        itens,
        ...(await this.somar(tx, definicao, q)),
        pagina,
        limite,
      };
    }, leitura);
  }
  /** Todas as linhas do filtro, na mesma ordem da tela. Uma única consulta lê os dados. */
  async exportar(tipo: string, filtros: object, req: Pedido) {
    const { definicao, q, aplicados } = await this.preparar(tipo, filtros);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN']);
      const itens = await this.linhas(tx, definicao, q, limiteLinhas + 1);
      if (itens.length > limiteLinhas)
        throw falha(400, 'EXPORTACAO_GRANDE', 'Restrinja o filtro. O limite é de 100 mil linhas.');
      await auditar(tx, req.ator.id, 'relatorios', randomUUID(), 'EXPORTACAO', 'Exportação em CSV', {
        tipo,
        filtros: aplicados,
        linhas: itens.length,
      });
      return {
        nome: `relatorio-${tipo}-${dataNaFazenda()}.csv`,
        linhas: itens.length,
        conteudo: escreverCsv(definicao.colunas(q), itens),
      };
    });
  }
  /** Cada cartão usa os totais do relatório que lista os seus registros. */
  async painel(q: FiltroPainel) {
    const { de, ate } = resolverPeriodo(q);
    const dias = (Date.parse(ate) - Date.parse(de)) / 86400000 + 1;
    const consultas = {
      ativos: { tipo: 'rebanho', filtros: { situacao: 'ativos' } },
      lactacao: { tipo: 'rebanho', filtros: indicadoresLactacao.documentadas },
      pendentes: { tipo: 'rebanho', filtros: indicadoresLactacao.pendentes },
      individual: { tipo: 'leite', filtros: { visao: 'LANCAMENTOS', de, ate } },
      tanque: { tipo: 'leite', filtros: { visao: 'TANQUE', de, ate } },
      estoque: { tipo: 'estoque', filtros: {} },
    } satisfies Record<string, Consulta>;
    type Nome = keyof typeof consultas;
    const somas = await this.banco.db.transaction(async (tx) => {
      const lidas = {} as Record<Nome, { total: number; totais: Total[] }>;
      for (const [nome, { tipo, filtros }] of Object.entries(consultas)) {
        const { definicao, q } = await this.preparar(tipo, filtros);
        lidas[nome as Nome] = await this.somar(tx, definicao, q);
      }
      return lidas;
    }, leitura);
    const parte = (nome: Nome, campo: string) => somas[nome].totais.find((t) => t.campo === campo)!;
    const partes = (nome: Nome, ...campos: string[]) => campos.map((c) => parte(nome, c));
    const hoje = dataNaFazenda();
    const atual = { referencia: hoje };
    const periodo = { de, ate, dias };
    return {
      referencia: hoje,
      periodo,
      cartoes: [
        {
          codigo: 'ATIVOS',
          titulo: 'Animais ativos',
          valor: somas.ativos.total,
          tipo: 'NUMERO',
          unidade: 'fichas',
          definicao: 'Fichas ativas do rebanho. Arquivados e animais de fora não entram.',
          ...atual,
          cobertura: partes('ativos', 'femeas', 'machos', 'semSexo'),
          registros: consultas.ativos,
        },
        {
          codigo: 'EM_LACTACAO',
          titulo: 'Em lactação',
          valor: somas.lactacao.total,
          tipo: 'NUMERO',
          unidade: 'fêmeas',
          definicao: 'Fêmeas ativas com um período de lactação registrado que inclui hoje.',
          ...atual,
          cobertura: partes('ativos', 'femeas', 'lactacaoSemSexo'),
          registros: consultas.lactacao,
        },
        {
          codigo: 'LACTACAO_PENDENTE',
          titulo: 'Lactações a confirmar',
          valor: somas.pendentes.total,
          tipo: 'NUMERO',
          unidade: 'fichas',
          definicao:
            'Fichas ativas com notícia de lactação sem data de início. Ficam fora de “Em lactação”.',
          ...atual,
          cobertura: [],
          registros: consultas.pendentes,
        },
        {
          codigo: 'LEITE_INDIVIDUAL',
          titulo: 'Leite individual',
          valor: parte('individual', 'litros').valor,
          tipo: 'LITROS',
          unidade: 'litros',
          definicao: 'Soma dos totais diários lançados por animal no período. Não se compara ao tanque.',
          periodo,
          cobertura: partes('individual', 'animais', 'dias'),
          registros: consultas.individual,
        },
        {
          codigo: 'TANQUE',
          titulo: 'Leite no tanque',
          valor: parte('tanque', 'litros').valor,
          tipo: 'LITROS',
          unidade: 'litros',
          definicao: 'Soma das leituras do tanque no período. É um total coletivo.',
          periodo,
          cobertura: partes('tanque', 'dias'),
          registros: consultas.tanque,
        },
        {
          codigo: 'DOSES',
          titulo: 'Doses em estoque',
          valor: parte('estoque', 'doses').valor,
          tipo: 'NUMERO',
          unidade: 'doses',
          definicao: 'Soma do saldo dos lotes, comparada à soma dos movimentos do extrato.',
          ...atual,
          cobertura: partes('estoque', 'extrato', 'comDoses', 'divergentes'),
          registros: consultas.estoque,
        },
      ],
    };
  }
}
