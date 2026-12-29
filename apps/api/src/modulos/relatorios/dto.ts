import { Transform } from 'class-transformer';
import { IsIn, IsString, IsUUID, MaxLength } from 'class-validator';
import { DataCivil, opcional, Pagina } from '../identidade/dto';
import { ListarLotes } from '../estoque/dto';
import { Busca, normalizarBrinco } from '../rebanho/dto';

export { Busca as FiltroRebanho };
/** ANIMAIS soma por ficha. LANCAMENTOS e TANQUE listam cada medição. */
export const visoes = ['LANCAMENTOS', 'ANIMAIS', 'TANQUE'] as const;
export class FiltroLeite extends Pagina {
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
  @IsIn(visoes) visao: (typeof visoes)[number] = 'LANCAMENTOS';
  /** Só em ANIMAIS. */
  @opcional() @IsIn(['COM_DADO', 'SEM_DADO']) medicao?: 'COM_DADO' | 'SEM_DADO';
  @Transform(({ value }) => (typeof value === 'string' ? normalizarBrinco(value) : value))
  @IsString()
  @MaxLength(120)
  busca = '';
}
export class FiltroEstoque extends ListarLotes {
  /** Limita a lotes em que o saldo difere do extrato. */
  @opcional() @IsIn(['true']) divergente?: 'true';
}
export class FiltroReproducao extends Pagina {
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
  @opcional() @IsUUID() matrizId?: string;
  @opcional() @IsIn(['INSEMINACAO', 'PARTO']) evento?: 'INSEMINACAO' | 'PARTO';
  @IsIn(['validas', 'canceladas', 'todas']) situacao = 'validas';
}
export class FiltroPainel {
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
}
