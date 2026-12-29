export interface Animal {
  id: string;
  origem: 'REBANHO' | 'EXTERNO';
  /** Nulo somente em animais externos. */
  brinco: string | null;
  nome: string | null;
  sexo: 'F' | 'M' | null;
  raca: string | null;
  nascimento: string | null;
  arquivado: boolean;
  versao: number;
  paiId: string | null;
  maeId: string | null;
  filiacaoFonte: string | null;
}
export interface Lista<T> {
  itens: T[];
  total: number;
  pagina: number;
  limite: number;
}
/** Brinco e nome, quando conhecidos. */
export const rotulo = (a: { brinco: string | null; nome: string | null }) =>
  [a.brinco, a.nome].filter(Boolean).join(' · ') || 'Sem identificação';
