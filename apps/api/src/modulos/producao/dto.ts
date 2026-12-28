import { IsInt, Length, Matches, Min, ValidateIf } from 'class-validator';
import { aparar, DataCivil, opcional } from '../identidade/dto';

class Correcao {
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
export class AbrirLactacao {
  @DataCivil() inicio!: string;
  /** Primeiro dia fora do período. Nulo ou ausente mantém o período em aberto. */
  @ValidateIf((_o, v) => v != null) @DataCivil() fim?: string | null;
}
export class CorrigirLactacao extends Correcao {
  @opcional() @DataCivil() inicio?: string;
  /** Nulo reabre o período. */
  @ValidateIf((_o, v) => v != null) @DataCivil() fim?: string | null;
}
export class InformarPendencia {
  @DataCivil() data!: string;
  @aparar() @Length(1, 200) fonte!: string;
}
export class DescartarPendencia {
  @aparar() @Length(1, 300) motivo!: string;
}
// Litros trafegam como texto para preservar a escala. O sinal negativo é recusado.
export class LancarProducao {
  @DataCivil() data!: string;
  @Matches(/^\d{1,3}(\.\d{1,2})?$/) litros!: string;
  @aparar() @Length(1, 120) origem!: string;
}
export class CorrigirProducao extends Correcao {
  @opcional() @DataCivil() data?: string;
  @opcional() @Matches(/^\d{1,3}(\.\d{1,2})?$/) litros?: string;
}
export class LancarTanque {
  @DataCivil() data!: string;
  @Matches(/^\d{1,6}(\.\d{1,2})?$/) litros!: string;
  @aparar() @Length(1, 120) origem!: string;
}
export class CorrigirTanque extends Correcao {
  @opcional() @DataCivil() data?: string;
  @opcional() @Matches(/^\d{1,6}(\.\d{1,2})?$/) litros?: string;
}
export class Periodo {
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
}
