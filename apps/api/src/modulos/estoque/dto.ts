import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { racas, situacoesCusto, type SituacaoCusto } from '../../plataforma/schema';
import { aparar, DataCivil, nulavel, opcional, Pagina } from '../identidade/dto';

const codigo = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));
export class NovoFornecedor {
  @aparar() @Length(1, 120) nome!: string;
  /** CPF ou CNPJ, com ou sem pontuação. */
  @nulavel()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/[\s./-]/g, '').toUpperCase() : value,
  )
  @Matches(/^(\d{11}|[0-9A-Z]{12}\d{2})$/)
  documento?: string | null;
  @nulavel() @aparar() @Length(1, 120) contato?: string | null;
}
export class NovoTouro {
  /** Animal já cadastrado, inclusive como ancestral. Dispensa os dados do touro externo. */
  @opcional() @IsUUID() animalId?: string;
  @opcional() @aparar() @Length(1, 120) nome?: string;
  @nulavel() @IsIn(racas) raca?: string | null;
  @nulavel() @DataCivil() nascimento?: string | null;
  @aparar() @Length(1, 80) central!: string;
  @codigo() @Length(1, 40) codigo!: string;
}
export class Consulta extends Pagina {
  @aparar() @IsString() @MaxLength(120) busca = '';
}
export class NovoLote {
  @IsUUID() touroId!: string;
  @IsUUID() fornecedorId!: string;
  @codigo() @Length(1, 60) codigo!: string;
  @aparar() @Length(1, 120) localizacao!: string;
  @IsIn(situacoesCusto) custoSituacao!: SituacaoCusto;
  @nulavel() @IsInt() @Min(0) @Max(100000000) custoCentavos?: number | null;
}
export class AlterarLote {
  @opcional() @IsBoolean() ativo?: boolean;
  @opcional() @IsUUID() touroId?: string;
  @opcional() @IsUUID() fornecedorId?: string;
  @opcional() @codigo() @Length(1, 60) codigo?: string;
  @opcional() @aparar() @Length(1, 120) localizacao?: string;
  @opcional() @IsIn(situacoesCusto) custoSituacao?: SituacaoCusto;
  @nulavel() @IsInt() @Min(0) @Max(100000000) custoCentavos?: number | null;
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
export class ListarLotes extends Pagina {
  @opcional() @IsUUID() touroId?: string;
  @opcional() @IsUUID() fornecedorId?: string;
  /** Limita a lotes com doses. */
  @opcional() @IsIn(['true']) disponivel?: 'true';
}
export const tiposAvulsos = ['ENTRADA', 'SAIDA', 'AJUSTE_ENTRADA', 'AJUSTE_SAIDA'] as const;
export type TipoAvulso = (typeof tiposAvulsos)[number];
export class NovoMovimento {
  @IsIn(tiposAvulsos) tipo!: TipoAvulso;
  /** Sempre positiva. O servidor define o sinal pelo tipo. */
  @IsInt() @Min(1) @Max(100000) quantidade!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
export class Estornar {
  @aparar() @Length(1, 300) motivo!: string;
}
export class Conciliar {
  /** Doses contadas no botijão. */
  @IsInt() @Min(0) @Max(100000) contagem!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
