import { IsIn, IsInt, Length, Min, ValidateIf } from 'class-validator';
import { tiposOcorrencia, type TipoOcorrencia } from '../../plataforma/schema';
import { aparar, DataCivil, opcional } from '../identidade/dto';

export class NovaOcorrencia {
  @DataCivil() data!: string;
  /** DIAGNOSTICO registra a conclusão de um profissional, nunca do sistema. */
  @IsIn(tiposOcorrencia) tipo!: TipoOcorrencia;
  @aparar() @Length(1, 2000) descricao!: string;
  @ValidateIf((_o, v) => v != null) @aparar() @Length(1, 60) categoria?: string | null;
  /** Quem observou ou o profissional que fez o diagnóstico. */
  @aparar() @Length(1, 120) responsavel!: string;
}
export class CorrigirOcorrencia {
  @opcional() @DataCivil() data?: string;
  @opcional() @IsIn(tiposOcorrencia) tipo?: TipoOcorrencia;
  @opcional() @aparar() @Length(1, 2000) descricao?: string;
  @ValidateIf((_o, v) => v != null) @aparar() @Length(1, 60) categoria?: string | null;
  @opcional() @aparar() @Length(1, 120) responsavel?: string;
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
