import { formatarCentavos, formatarDia, formatarInteiro, formatarLitros } from '../../shared/medidas';
export type TipoColuna = 'TEXTO' | 'DATA' | 'NUMERO' | 'LITROS' | 'CENTAVOS';
export type Valor = string | number | null;
export interface Coluna {
  campo: string;
  titulo: string;
  tipo: TipoColuna;
}
export interface Total extends Coluna {
  valor: Valor;
}
export interface Relatorio {
  tipo: string;
  referencia: string;
  filtros: Record<string, string>;
  colunas: Coluna[];
  itens: Record<string, Valor>[];
  total: number;
  totais: Total[];
  pagina: number;
  limite: number;
}
export interface Cartao {
  codigo: string;
  titulo: string;
  valor: Valor;
  tipo: TipoColuna;
  unidade: string;
  definicao: string;
  referencia?: string;
  periodo?: { de: string; ate: string; dias: number };
  cobertura: Total[];
  registros: { tipo: string; filtros: Record<string, string> };
}
export interface Painel {
  referencia: string;
  periodo: { de: string; ate: string; dias: number };
  cartoes: Cartao[];
}
/** Uma medida sem registro aparece como ausência, nunca como zero. */
export function formatarValor(valor: Valor, tipo: TipoColuna) {
  if (valor === null) return tipo === 'LITROS' ? 'Sem medição' : '—';
  if (tipo === 'LITROS') return formatarLitros(String(valor));
  if (tipo === 'CENTAVOS') return formatarCentavos(Number(valor));
  if (tipo === 'NUMERO') return formatarInteiro(Number(valor));
  return tipo === 'DATA' ? formatarDia(String(valor)) : String(valor);
}
/** Campos preenchidos de um formulário de filtros. */
export function lerFiltros(formulario: EventTarget | null) {
  const filtros: Record<string, string> = {};
  new FormData(formulario as HTMLFormElement).forEach((valor, nome) => {
    if (valor !== '') filtros[nome] = String(valor);
  });
  return filtros;
}
