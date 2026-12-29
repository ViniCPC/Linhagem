import type { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/sessao';
import { formatarCentavos, type Correcao } from '../../shared/medidas';
import type { Lista } from '../rebanho/animal';
export type SituacaoCusto = 'DESCONHECIDO' | 'INFORMADO' | 'DOACAO';
interface Custo {
  custoSituacao: SituacaoCusto;
  custoCentavos: number | null;
}
export interface Touro {
  id: string;
  animalId: string;
  nome: string | null;
  brinco: string | null;
  origem: 'REBANHO' | 'EXTERNO';
  central: string;
  codigo: string;
  lotes: number;
  saldo: number;
}
export interface Fornecedor {
  id: string;
  nome: string;
  documento: string | null;
  contato: string | null;
}
export interface Lote extends Custo {
  id: string;
  codigo: string;
  localizacao: string;
  ativo: boolean;
  saldo: number;
  versao: number;
  touro: Pick<Touro, 'id' | 'animalId' | 'nome' | 'brinco' | 'central' | 'codigo'>;
  fornecedor: Pick<Fornecedor, 'id' | 'nome'>;
}
export interface LoteDetalhado extends Lote {
  entradas: number;
  saidas: number;
  movimentos: number;
  somaMovimentos: number;
  divergente: boolean;
  correcoes: Correcao<Custo & Pick<Lote, 'codigo' | 'localizacao'>>[];
}
export type TipoAvulso = 'ENTRADA' | 'SAIDA' | 'AJUSTE_ENTRADA' | 'AJUSTE_SAIDA';
export interface Movimento {
  id: string;
  tipo: TipoAvulso | 'ESTORNO';
  tipoOriginal: TipoAvulso | null;
  quantidade: number;
  variacao: number;
  saldoApos: number;
  motivo: string;
  autor: string;
  criadoEm: string;
  estornadoPor: string | null;
  inseminacaoId: string | null;
  /** Matriz da inseminação que gerou o movimento. */
  matrizId: string | null;
}
export const nomesTipos: Record<TipoAvulso, string> = {
  ENTRADA: 'Entrada',
  SAIDA: 'Saída',
  AJUSTE_ENTRADA: 'Ajuste de entrada',
  AJUSTE_SAIDA: 'Ajuste de saída',
};
export function descreverCusto({ custoSituacao, custoCentavos }: Custo) {
  if (custoSituacao === 'DESCONHECIDO') return 'Desconhecido';
  if (custoSituacao === 'DOACAO') return 'Doação, sem custo';
  return formatarCentavos(custoCentavos ?? 0) + ' por dose';
}
/** Percorre as páginas de um cadastro curto para preencher as listas de escolha. */
export async function carregarTodos<T>(http: HttpClient, rota: string) {
  const itens: T[] = [];
  for (let pagina = 1; ; pagina++) {
    const r = await firstValueFrom(http.get<Lista<T>>(api + rota, { params: { pagina, limite: 100 } }));
    itens.push(...r.itens);
    if (!r.itens.length || itens.length >= r.total) return itens;
  }
}
