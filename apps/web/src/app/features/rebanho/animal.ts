export interface Animal {
  id: string;
  brinco: string;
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
/** Animais externos podem não ter brinco nesta fazenda. */
export const rotulo = (a: { brinco: string | null; nome: string | null }) =>
  [a.brinco, a.nome].filter(Boolean).join(' · ') || 'Sem identificação';
