import type { Animal } from '../rebanho/animal';
import type { Touro } from '../estoque/tipos';
export type Resultado = 'PRENHE' | 'VAZIA' | 'INCONCLUSIVO' | 'OUTRO';
export const nomesResultados: Record<Resultado, string> = {
  PRENHE: 'Prenhe',
  VAZIA: 'Vazia',
  INCONCLUSIVO: 'Inconclusivo',
  OUTRO: 'Outro',
};
export type Resumo = Pick<Animal, 'id' | 'brinco' | 'nome'>;
export interface Inseminacao {
  id: string;
  origem: 'ATUAL' | 'HISTORICO';
  data: string | null;
  referencia: string | null;
  autor: string;
  lote: { id: string; codigo: string } | null;
  touro: Pick<Touro, 'id' | 'animalId' | 'brinco' | 'nome' | 'central' | 'codigo'> | null;
  canceladaEm: string | null;
  canceladaPor: string | null;
  cancelamentoMotivo: string | null;
  doseUsada: boolean | null;
  partoId: string | null;
  resultados: {
    id: string;
    data: string;
    retificaId: string | null;
    resultado: Resultado;
    observacao: string | null;
    responsavel: string;
    autor: string;
  }[];
}
export interface Parto {
  id: string;
  data: string;
  inseminacao: { id: string; data: string | null } | null;
  touro: { animalId: string; brinco: string | null; nome: string | null } | null;
  paiConfirmado: boolean;
  observacao: string | null;
  autor: string;
  canceladoEm: string | null;
  canceladoPor: string | null;
  cancelamentoMotivo: string | null;
  crias: Resumo[];
}
