import { and, sql, type SQL } from 'drizzle-orm';
import { falha } from '../../plataforma/http';
import {
  animais,
  coletasTanque,
  fornecedores,
  inseminacoes,
  lotes,
  movimentos,
  partos,
  partosCrias,
  producoes,
  resultados,
  touros,
  usuarios,
} from '../../plataforma/schema';
import { filtroLotes } from '../estoque/repositories/lotes.repository';
import type { Pagina } from '../identidade/dto';
import { resolverPeriodo } from '../producao/medicoes.service';
import { buscaAnimal, filtroAnimais } from '../rebanho/animais.service';
import { comPendencia, inicioDaLactacao } from '../rebanho/lancamentos';
import { conferirPeriodo } from '../reproducao/inseminacoes.service';
import { FiltroEstoque, FiltroLeite, FiltroRebanho, FiltroReproducao } from './dto';

export type TipoColuna = 'TEXTO' | 'DATA' | 'NUMERO' | 'LITROS' | 'CENTAVOS';
export type Coluna = { campo: string; titulo: string; tipo: TipoColuna };
/** Uma consulta por relatório. A tela, os totais, o painel e o CSV partem da mesma `fonte`. */
export interface Relatorio<F extends Pagina> {
  filtro: new () => F;
  /** Confere combinações e completa valores padrão, para que apareçam na resposta. */
  preparar?: (q: F) => void;
  fonte: (q: F) => SQL;
  ordem: (q: F) => SQL;
  colunas: (q: F) => Coluna[];
  totais: (q: F) => (Coluna & { valor: SQL })[];
}
const coluna = (campo: string, titulo: string, tipo: TipoColuna = 'TEXTO'): Coluna => ({
  campo,
  titulo,
  tipo,
});
const total = (campo: string, titulo: string, valor: SQL, tipo: TipoColuna = 'NUMERO') => ({
  ...coluna(campo, titulo, tipo),
  valor,
});
const dia = (valor: unknown) => sql`to_char(${valor}, 'YYYY-MM-DD')`;
const contar = (condicao?: SQL) =>
  condicao ? sql`(count(*) filter (where ${condicao}))::int` : sql`count(*)::int`;

const rebanho: Relatorio<FiltroRebanho> = {
  filtro: FiltroRebanho,
  fonte: (q) => sql`
    select ${animais.id} as "animalId", ${animais.brinco} as brinco, ${animais.nome} as nome,
      case ${animais.sexo} when 'F' then 'Fêmea' when 'M' then 'Macho' end as sexo,
      initcap(${animais.raca}) as raca, ${dia(animais.nascimento)} as nascimento,
      case when ${animais.origem} = 'EXTERNO' then 'Externo'
        when ${animais.arquivado} then 'Arquivado' else 'Ativo' end as situacao,
      ${dia(inicioDaLactacao())} as "lactacaoDesde",
      case when ${comPendencia} then 'A confirmar' end as pendencia,
      coalesce(mae.brinco, mae.nome) as mae, coalesce(pai.brinco, pai.nome) as pai
    from ${animais}
      left join animais mae on mae.id = ${animais.maeId}
      left join animais pai on pai.id = ${animais.paiId}
    where ${filtroAnimais(q) ?? sql`true`}`,
  ordem: (q) => (q.ordenar === 'nome' ? sql`nome, "animalId"` : sql`brinco, "animalId"`),
  colunas: () => [
    coluna('brinco', 'Brinco'),
    coluna('nome', 'Nome'),
    coluna('sexo', 'Sexo'),
    coluna('raca', 'Raça'),
    coluna('nascimento', 'Nascimento', 'DATA'),
    coluna('situacao', 'Situação'),
    coluna('lactacaoDesde', 'Em lactação desde', 'DATA'),
    coluna('pendencia', 'Lactação informada'),
    coluna('mae', 'Mãe'),
    coluna('pai', 'Pai'),
  ],
  totais: () => [
    total('femeas', 'Fêmeas', contar(sql`sexo = 'Fêmea'`)),
    total('machos', 'Machos', contar(sql`sexo = 'Macho'`)),
    total('semSexo', 'Sexo não informado', contar(sql`sexo is null`)),
    total(
      'emLactacao',
      'Fêmeas em lactação',
      contar(sql`"lactacaoDesde" is not null and sexo = 'Fêmea'`),
    ),
    total(
      'lactacaoSemSexo',
      'Em lactação com sexo não informado',
      contar(sql`"lactacaoDesde" is not null and sexo is null`),
    ),
    total('pendentes', 'Lactações a confirmar', contar(sql`pendencia is not null`)),
  ],
};

const situacaoDoAnimal = sql`case when ${animais.arquivado} then 'Arquivado' else 'Ativo' end`;
const visoes: Record<FiltroLeite['visao'], Omit<Relatorio<FiltroLeite>, 'filtro' | 'preparar'>> = {
  LANCAMENTOS: {
    fonte: (q) => sql`
      select ${producoes.id} as id, ${animais.id} as "animalId", ${dia(producoes.data)} as data,
        ${animais.brinco} as brinco, ${animais.nome} as nome, ${producoes.litros} as litros,
        ${producoes.origem} as origem, ${usuarios.nome} as autor
      from ${producoes}
        join ${animais} on ${animais.id} = ${producoes.animalId}
        join ${usuarios} on ${usuarios.id} = ${producoes.autorId}
      where ${and(sql`${producoes.data} between ${q.de} and ${q.ate}`, buscaAnimal(q.busca))}`,
    ordem: () => sql`data desc, brinco, id`,
    colunas: () => [
      coluna('data', 'Data', 'DATA'),
      coluna('brinco', 'Brinco'),
      coluna('nome', 'Nome'),
      coluna('litros', 'Litros', 'LITROS'),
      coluna('origem', 'Origem do dado'),
      coluna('autor', 'Lançado por'),
    ],
    totais: () => [
      // A soma sem linhas é nula. Ausência de medição não é produção zero.
      total('litros', 'Leite individual', sql`sum(litros)`, 'LITROS'),
      total('animais', 'Animais com medição', sql`count(distinct "animalId")::int`),
      total('dias', 'Dias com medição', sql`count(distinct data)::int`),
    ],
  },
  ANIMAIS: {
    fonte: (q) => sql`
      select ${animais.id} as "animalId", ${animais.brinco} as brinco, ${animais.nome} as nome,
        ${situacaoDoAnimal} as situacao, m.litros, coalesce(m.dias, 0) as dias, m.media,
        ${dia(sql`m.primeira`)} as primeira, ${dia(sql`m.ultima`)} as ultima
      from ${animais} left join (
        select ${producoes.animalId} as animal_id, sum(${producoes.litros}) as litros,
          count(*)::int as dias, round(avg(${producoes.litros}), 2) as media,
          min(${producoes.data}) as primeira, max(${producoes.data}) as ultima
        from ${producoes} where ${producoes.data} between ${q.de} and ${q.ate}
        group by ${producoes.animalId}
      ) m on m.animal_id = ${animais.id}
      where ${and(
        // Sem medição, entram as fichas ativas que poderiam ter uma.
        sql`(m.animal_id is not null or (${animais.origem} = 'REBANHO' and not ${animais.arquivado} and ${animais.sexo} is distinct from 'M'))`,
        q.medicao &&
          (q.medicao === 'COM_DADO' ? sql`m.animal_id is not null` : sql`m.animal_id is null`),
        buscaAnimal(q.busca),
      )}`,
    ordem: () => sql`brinco, "animalId"`,
    colunas: () => [
      coluna('brinco', 'Brinco'),
      coluna('nome', 'Nome'),
      coluna('situacao', 'Situação'),
      coluna('litros', 'Litros no período', 'LITROS'),
      coluna('dias', 'Dias medidos', 'NUMERO'),
      coluna('media', 'Média por dia medido', 'LITROS'),
      coluna('primeira', 'Primeira medição', 'DATA'),
      coluna('ultima', 'Última medição', 'DATA'),
    ],
    totais: () => [
      total('litros', 'Leite individual', sql`sum(litros)`, 'LITROS'),
      total('animais', 'Animais com medição', contar(sql`dias > 0`)),
      total('semDado', 'Animais sem medição', contar(sql`dias = 0`)),
    ],
  },
  TANQUE: {
    fonte: (q) => sql`
      select ${coletasTanque.id} as id, ${dia(coletasTanque.data)} as data,
        ${coletasTanque.litros} as litros, ${coletasTanque.origem} as origem, ${usuarios.nome} as autor
      from ${coletasTanque} join ${usuarios} on ${usuarios.id} = ${coletasTanque.autorId}
      where ${coletasTanque.data} between ${q.de} and ${q.ate}`,
    ordem: () => sql`data desc, id`,
    colunas: () => [
      coluna('data', 'Data', 'DATA'),
      coluna('litros', 'Litros no tanque', 'LITROS'),
      coluna('origem', 'Origem do dado'),
      coluna('autor', 'Lançado por'),
    ],
    totais: () => [
      total('litros', 'Leite no tanque', sql`sum(litros)`, 'LITROS'),
      total('dias', 'Dias com leitura', contar()),
    ],
  },
};
const leite: Relatorio<FiltroLeite> = {
  filtro: FiltroLeite,
  preparar(q) {
    Object.assign(q, resolverPeriodo(q));
    const recusar = (mensagem: string, campo: string) => falha(400, 'FILTRO_INVALIDO', mensagem, campo);
    if (q.medicao && q.visao !== 'ANIMAIS')
      throw recusar('Este filtro só vale para o resumo por animal.', 'medicao');
    if (q.busca && q.visao === 'TANQUE')
      throw recusar('O tanque é coletivo e não tem animal para buscar.', 'busca');
  },
  fonte: (q) => visoes[q.visao].fonte(q),
  ordem: (q) => visoes[q.visao].ordem(q),
  colunas: (q) => visoes[q.visao].colunas(q),
  totais: (q) => visoes[q.visao].totais(q),
};

const somaDoExtrato = sql`coalesce((select sum(${movimentos.variacao}) from ${movimentos}
  where ${movimentos.loteId} = ${lotes.id}), 0)::int`;
const estoque: Relatorio<FiltroEstoque> = {
  filtro: FiltroEstoque,
  fonte: (q) => sql`
    select ${lotes.id} as "loteId", coalesce(${animais.nome}, ${animais.brinco}) as touro,
      ${touros.central} as central, ${touros.codigo} as "codigoTouro", ${fornecedores.nome} as fornecedor,
      ${lotes.codigo} as lote, ${lotes.localizacao} as localizacao, ${lotes.saldo} as saldo,
      ${somaDoExtrato} as extrato,
      case when ${lotes.saldo} = ${somaDoExtrato} then 'Confere' else 'Divergente' end as conferencia,
      case ${lotes.custoSituacao} when 'INFORMADO' then 'Informado' when 'DOACAO' then 'Doação'
        else 'Desconhecido' end as custo,
      ${lotes.custoCentavos} as "custoCentavos"
    from ${lotes}
      join ${touros} on ${touros.id} = ${lotes.touroId}
      join ${animais} on ${animais.id} = ${touros.animalId}
      join ${fornecedores} on ${fornecedores.id} = ${lotes.fornecedorId}
    where ${and(sql`true`, filtroLotes(q), q.divergente && sql`${lotes.saldo} <> ${somaDoExtrato}`)}`,
  ordem: () => sql`touro, central, "codigoTouro", lote, "loteId"`,
  colunas: () => [
    coluna('touro', 'Touro'),
    coluna('central', 'Central'),
    coluna('codigoTouro', 'Código do touro'),
    coluna('fornecedor', 'Fornecedor'),
    coluna('lote', 'Lote'),
    coluna('localizacao', 'Localização'),
    coluna('saldo', 'Saldo em doses', 'NUMERO'),
    coluna('extrato', 'Soma do extrato', 'NUMERO'),
    coluna('conferencia', 'Conferência'),
    coluna('custo', 'Situação do custo'),
    coluna('custoCentavos', 'Custo por dose', 'CENTAVOS'),
  ],
  totais: () => [
    total('doses', 'Doses em saldo', sql`coalesce(sum(saldo), 0)::int`),
    total('extrato', 'Soma do extrato', sql`coalesce(sum(extrato), 0)::int`),
    total('comDoses', 'Lotes com doses', contar(sql`saldo > 0`)),
    total('divergentes', 'Lotes divergentes', contar(sql`saldo <> extrato`)),
  ],
};

const noPeriodo = (q: FiltroReproducao, data: SQL, cancelada: SQL, matriz: SQL) =>
  and(
    sql`true`,
    q.de ? sql`${data} >= ${q.de}` : undefined,
    q.ate ? sql`${data} <= ${q.ate}` : undefined,
    q.matrizId ? sql`${matriz} = ${q.matrizId}` : undefined,
    q.situacao === 'todas'
      ? undefined
      : q.situacao === 'canceladas'
        ? sql`${cancelada} is not null`
        : sql`${cancelada} is null`,
  );
const identidade = sql`matriz.id as "animalId", matriz.brinco, matriz.nome`;
const situacaoDoEvento = (cancelada: SQL) =>
  sql`case when ${cancelada} is null then 'Registrada' else 'Cancelada' end as situacao`;
const reproducao: Relatorio<FiltroReproducao> = {
  filtro: FiltroReproducao,
  preparar: conferirPeriodo,
  fonte: (q) => sql`
    select i.id, ${dia(sql`i.data`)} as data, 'Inseminação' as evento, ${identidade},
      coalesce(pai.nome, pai.brinco) as touro, l.codigo as lote,
      case i.origem when 'ATUAL' then 'Atual' else 'Histórico' end as origem,
      (select case r.resultado when 'PRENHE' then 'Prenhe' when 'VAZIA' then 'Vazia'
          when 'INCONCLUSIVO' then 'Inconclusivo' else 'Outro' end
        from ${resultados} r where r.inseminacao_id = i.id
        order by r.data desc, r.criado_em desc, r.id desc limit 1) as resultado,
      null::int as crias, ${situacaoDoEvento(sql`i.cancelada_em`)}, autor.nome as autor
    from ${inseminacoes} i
      join animais matriz on matriz.id = i.matriz_id
      join usuarios autor on autor.id = i.autor_id
      left join ${lotes} l on l.id = i.lote_id
      left join ${touros} t on t.id = i.touro_id
      left join animais pai on pai.id = t.animal_id
    where ${q.evento === 'PARTO' ? sql`false` : noPeriodo(q, sql`i.data`, sql`i.cancelada_em`, sql`i.matriz_id`)}
    union all
    select p.id, ${dia(sql`p.data`)}, 'Parto', ${identidade},
      case when p.pai_confirmado then coalesce(pai.nome, pai.brinco) end, null, null, null,
      (select count(*)::int from ${partosCrias} c where c.parto_id = p.id),
      ${situacaoDoEvento(sql`p.cancelado_em`)}, autor.nome
    from ${partos} p
      join animais matriz on matriz.id = p.mae_id
      join usuarios autor on autor.id = p.autor_id
      left join ${inseminacoes} i on i.id = p.inseminacao_id
      left join ${touros} t on t.id = i.touro_id
      left join animais pai on pai.id = t.animal_id
    where ${q.evento === 'INSEMINACAO' ? sql`false` : noPeriodo(q, sql`p.data`, sql`p.cancelado_em`, sql`p.mae_id`)}`,
  ordem: () => sql`data desc nulls last, evento, brinco, id`,
  colunas: () => [
    coluna('data', 'Data', 'DATA'),
    coluna('evento', 'Evento'),
    coluna('brinco', 'Matriz'),
    coluna('nome', 'Nome'),
    coluna('touro', 'Touro'),
    coluna('lote', 'Lote'),
    coluna('origem', 'Origem do registro'),
    coluna('resultado', 'Último resultado informado'),
    coluna('crias', 'Crias com ficha', 'NUMERO'),
    coluna('situacao', 'Situação'),
    coluna('autor', 'Lançado por'),
  ],
  totais: () => [
    total('inseminacoes', 'Inseminações', contar(sql`evento = 'Inseminação'`)),
    total('partos', 'Partos', contar(sql`evento = 'Parto'`)),
    total('crias', 'Crias com ficha', sql`coalesce(sum(crias), 0)::int`),
    total('semData', 'Sem data conhecida', contar(sql`data is null`)),
  ],
};

export const relatorios = { rebanho, leite, estoque, reproducao };
export type TipoRelatorio = keyof typeof relatorios;
