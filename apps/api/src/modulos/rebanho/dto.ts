import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, IsUUID, Length, MaxLength, Min, ValidateIf } from 'class-validator';
import { racas, sexos, type Sexo } from '../../plataforma/schema';
import { DataCivil, aparar, nulavel, opcional, Pagina } from '../identidade/dto';
export const normalizarBrinco = (s: string) => s.trim().toUpperCase();
const brinco = () =>
  Transform(({ value }) => (typeof value === 'string' ? normalizarBrinco(value) : value));
class DadosAnimal {
  @nulavel() @aparar() @Length(1, 120) nome?: string | null;
  @nulavel() @IsIn(sexos) sexo?: Sexo | null;
  @nulavel() @IsIn(racas) raca?: string | null;
  @nulavel()
  @DataCivil()
  nascimento?: string | null;
}
export class CriarAnimal extends DadosAnimal {
  @brinco() @Length(1, 40) brinco!: string;
}
export class AlterarAnimal extends DadosAnimal {
  @opcional() @brinco() @Length(1, 40) brinco?: string;
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
export class ArquivarAnimal {
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
export class ReativarAnimal extends ArquivarAnimal {
  /** Brinco lido no animal, para conferir a identificação antes de reativar. */
  @brinco() @Length(1, 40) brinco!: string;
}
export class Filiacao {
  /** Nulo mantém o vínculo como desconhecido. O campo é obrigatório. */
  @ValidateIf((_o, v) => v !== null) @IsUUID() paiId!: string | null;
  @ValidateIf((_o, v) => v !== null) @IsUUID() maeId!: string | null;
  @aparar() @Length(1, 200) fonte!: string;
  @IsInt() @Min(1) versao!: number;
}
export class Busca extends Pagina {
  @brinco() @IsString() @MaxLength(120) busca = '';
  @IsIn(['ativos', 'arquivados', 'todos']) situacao = 'ativos';
  @opcional() @IsIn([...sexos, 'DESCONHECIDO']) sexo?: Sexo | 'DESCONHECIDO';
  @opcional() @IsIn(['DOCUMENTADA', 'PENDENTE']) lactacao?: 'DOCUMENTADA' | 'PENDENTE';
  @IsIn(['REBANHO', 'EXTERNO', 'TODAS']) origem = 'REBANHO';
  @IsIn(['brinco', 'nome']) ordenar = 'brinco';
}
