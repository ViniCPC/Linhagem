import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsUUID,
  Length,
  ValidateIf,
} from 'class-validator';
import {
  origensInseminacao,
  situacoesResultado,
  type OrigemInseminacao,
  type SituacaoResultado,
} from '../../plataforma/schema';
import { aparar, DataCivil, nulavel, opcional, Pagina } from '../identidade/dto';

class Periodo extends Pagina {
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
}
export class BuscarInseminacoes extends Periodo {
  @opcional() @IsUUID() matrizId?: string;
}
export class BuscarPartos extends Periodo {
  /** Mãe do parto. */
  @opcional() @IsUUID() maeId?: string;
}
export class NovaInseminacao {
  @IsUUID() matrizId!: string;
  @IsIn(origensInseminacao) origem!: OrigemInseminacao;
  /** Pode faltar somente no registro histórico. */
  @nulavel() @DataCivil() data?: string | null;
  /** Obrigatório em ATUAL. O touro vem do lote. */
  @nulavel() @IsUUID() loteId?: string | null;
  /** Só em HISTORICO, quando o touro for conhecido e estiver no catálogo. */
  @nulavel() @IsUUID() touroId?: string | null;
  /** Fonte do registro histórico. */
  @nulavel() @aparar() @Length(1, 200) referencia?: string | null;
}
export class NovoResultado {
  @opcional() @IsUUID() retificaId?: string;
  @DataCivil() data!: string;
  @IsIn(situacoesResultado) resultado!: SituacaoResultado;
  @nulavel() @aparar() @Length(1, 1000) observacao?: string | null;
  /** Quem informou o resultado. */
  @aparar() @Length(1, 120) responsavel!: string;
}
export class CancelarInseminacao {
  @aparar() @Length(1, 300) motivo!: string;
  /** Decisão explícita sobre a dose. Não se aplica ao registro histórico. */
  @nulavel() @IsBoolean() doseUsada?: boolean | null;
}
export class NovoParto {
  @IsUUID() maeId!: string;
  @DataCivil() data!: string;
  @nulavel() @IsUUID() inseminacaoId?: string | null;
  /** Fichas já cadastradas. Um parto pode não ter nenhuma. */
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  criaIds: string[] = [];
  /** A equipe confirma que o touro da inseminação é o pai das crias. */
  @IsBoolean() paiConfirmado = false;
  @nulavel() @aparar() @Length(1, 1000) observacao?: string | null;
}
export class CancelarParto {
  @aparar() @Length(1, 300) motivo!: string;
}
