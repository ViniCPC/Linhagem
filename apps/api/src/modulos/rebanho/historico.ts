import { sql } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { fusoFazenda } from '../../plataforma/tempo';

export type OrigemHistorico =
  'FICHA' | 'LACTACAO' | 'OCORRENCIA' | 'INSEMINACAO' | 'RESULTADO' | 'PARTO';
interface Item extends Record<string, unknown> {
  id: string;
  /** Registro de onde o item veio. */
  origem: OrigemHistorico;
  /** Data do fato. Nula quando a equipe não a conhece. */
  data: string | null;
  /** Só as mudanças da ficha têm hora. */
  instante: string | null;
  autor: string | null;
  acao: string | null;
  motivo: string | null;
  detalhes: Record<string, unknown> | null;
}
const nomear = (alias: string) =>
  sql.raw(`nullif(concat_ws(' · ', ${alias}.brinco, ${alias}.nome), '')`);

/** Fatos de um animal, reunidos dos registros de cada módulo. O leite diário tem consulta própria. */
const fatos = (id: string) => sql`
  select a.id, 'FICHA' as origem, (a.instante at time zone ${fusoFazenda})::date as data, a.instante,
    a.autor_id, a.acao::text as acao, a.motivo::text as motivo, a.detalhes
  from auditoria a where a.entidade = 'animais' and a.entidade_id = ${id}
  union all
  select l.id, 'LACTACAO', l.inicio, null, null, null, null, jsonb_build_object('fim', l.fim)
  from lactacoes l where l.animal_id = ${id}
  union all
  select o.id, 'OCORRENCIA', o.data, null, o.autor_id, null, null,
    jsonb_build_object('tipo', o.tipo, 'descricao', o.descricao, 'categoria', o.categoria,
      'responsavel', o.responsavel)
  from ocorrencias o where o.animal_id = ${id}
  union all
  select i.id, 'INSEMINACAO', i.data, null, i.autor_id, null, null,
    jsonb_build_object('registro', i.origem, 'lote', l.codigo, 'touro', ${nomear('ta')},
      'referencia', i.referencia, 'cancelada', i.cancelada_em is not null, 'doseUsada', i.dose_usada)
  from inseminacoes i left join lotes l on l.id = i.lote_id left join touros t on t.id = i.touro_id
    left join animais ta on ta.id = t.animal_id
  where i.matriz_id = ${id}
  union all
  select r.id, 'RESULTADO', r.data, null, r.autor_id, null, null,
    jsonb_build_object('retificaId',r.retifica_id,'resultado', r.resultado, 'observacao', r.observacao, 'responsavel', r.responsavel,
      'inseminacaoId', i.id, 'inseminadaEm', i.data, 'cancelada', i.cancelada_em is not null)
  from resultados_inseminacao r join inseminacoes i on i.id = r.inseminacao_id
  where i.matriz_id = ${id}
  union all
  select p.id, 'PARTO', p.data, null, p.autor_id, null, null,
    jsonb_build_object('papel', case when p.mae_id = ${id} then 'MAE' else 'CRIA' end,
      'mae', ${nomear('m')}, 'observacao', p.observacao, 'cancelada', p.cancelado_em is not null,
      'crias', coalesce((select jsonb_agg(${nomear('c')} order by c.brinco)
        from partos_crias pc join animais c on c.id = pc.animal_id where pc.parto_id = p.id), '[]'))
  from partos p join animais m on m.id = p.mae_id
  where p.mae_id = ${id}
    or exists (select 1 from partos_crias pc where pc.parto_id = p.id and pc.animal_id = ${id})`;

/** Do fato mais recente ao mais antigo. O id desempata. Datas desconhecidas ficam no fim. */
export async function lerHistorico(tx: Transacao, id: string, limite: number, salto: number) {
  const { rows } = await tx.execute<Item>(sql`
    select f.id, f.origem, to_char(f.data, 'YYYY-MM-DD') as data,
      to_char(f.instante at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as instante,
      u.nome as autor, f.acao, f.motivo, f.detalhes
    from (${fatos(id)}) f left join usuarios u on u.id = f.autor_id
    order by f.data desc nulls last, f.instante desc nulls last, f.id desc
    limit ${limite} offset ${salto}`);
  const contagem = await tx.execute<{ total: number }>(
    sql`select count(*)::int as total from (${fatos(id)}) f`,
  );
  return { itens: rows, total: contagem.rows[0].total };
}
