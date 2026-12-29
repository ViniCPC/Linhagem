import { formatarDia } from '../../shared/medidas';
import { nomesResultados, type Resultado } from '../reproducao/tipos';
import type { Animal } from './animal';
interface Base {
  id: string;
  autor: string | null;
}
/** Mudança na própria ficha, com valores anteriores. */
export interface EventoFicha extends Base {
  origem: 'FICHA';
  data: string;
  instante: string;
  acao: string;
  motivo: string;
  detalhes: { antes?: Animal; depois: Animal; pais?: { pai: string | null; mae: string | null } };
}
interface Registro<O extends string, D> extends Base {
  origem: O;
  data: string | null;
  detalhes: D;
}
export type Fato =
  | Registro<'LACTACAO', { fim: string | null }>
  | Registro<
      'OCORRENCIA',
      { tipo: string; descricao: string; categoria: string | null; responsavel: string }
    >
  | Registro<
      'INSEMINACAO',
      {
        registro: 'ATUAL' | 'HISTORICO';
        lote: string | null;
        touro: string | null;
        referencia: string | null;
        cancelada: boolean;
        doseUsada: boolean | null;
      }
    >
  | Registro<
      'RESULTADO',
      {
        resultado: Resultado;
        retificaId: string | null;
        observacao: string | null;
        responsavel: string;
        inseminadaEm: string | null;
        cancelada: boolean;
      }
    >
  | Registro<
      'PARTO',
      {
        papel: 'MAE' | 'CRIA';
        mae: string | null;
        crias: string[];
        observacao: string | null;
        cancelada: boolean;
      }
    >;
export type Evento = EventoFicha | Fato;
const juntar = (...partes: (string | null | false)[]) => partes.filter(Boolean).join(' · ');
/** Texto de um registro no histórico da ficha. Repete o que foi informado, sem interpretar. */
export function descreverFato(f: Fato): { titulo: string; texto: string } {
  switch (f.origem) {
    case 'LACTACAO':
      return {
        titulo: 'Início de lactação',
        texto: f.detalhes.fim ? 'Encerrada em ' + formatarDia(f.detalhes.fim) : 'Em aberto',
      };
    case 'OCORRENCIA': {
      const d = f.detalhes;
      return {
        titulo: d.tipo === 'DIAGNOSTICO' ? 'Diagnóstico registrado por profissional' : 'Observação',
        texto: juntar(d.descricao, d.categoria, d.responsavel),
      };
    }
    case 'INSEMINACAO': {
      const d = f.detalhes;
      const dose =
        d.doseUsada === null ? '' : d.doseUsada ? 'Dose usada, sem devolução' : 'Dose devolvida ao lote';
      return {
        titulo: juntar(
          d.registro === 'ATUAL' ? 'Inseminação' : 'Inseminação histórica',
          d.cancelada && 'Cancelada',
        ),
        texto: juntar(
          d.touro ? 'Touro ' + d.touro : 'Touro não informado',
          d.lote && 'Lote ' + d.lote,
          d.referencia && 'Fonte: ' + d.referencia,
          dose,
        ),
      };
    }
    case 'RESULTADO': {
      const d = f.detalhes;
      return {
        titulo: juntar(
          (d.retificaId ? 'Retificação de resultado · ' : 'Resultado informado: ') +
            nomesResultados[d.resultado].toLowerCase(),
          d.cancelada && 'Inseminação cancelada',
        ),
        texto: juntar(
          d.inseminadaEm ? 'Inseminação de ' + formatarDia(d.inseminadaEm) : 'Inseminação sem data',
          d.observacao,
          d.responsavel,
        ),
      };
    }
    case 'PARTO': {
      const d = f.detalhes;
      return {
        titulo: juntar(d.papel === 'MAE' ? 'Parto' : 'Nascimento', d.cancelada && 'Cancelado'),
        texto: juntar(
          d.papel === 'CRIA'
            ? 'Mãe ' + (d.mae ?? 'sem identificação')
            : d.crias.length
              ? 'Crias: ' + d.crias.join(', ')
              : 'Nenhuma ficha de cria associada',
          d.observacao,
        ),
      };
    }
  }
}
