import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  Matches,
} from 'class-validator';
import { perfis, type Perfil } from '../../plataforma/schema';

export const aparar = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export const opcional = () => ValidateIf((_obj, v: unknown) => v !== undefined);
export const nulavel = () => ValidateIf((_obj, v: unknown) => v != null);
export const DataCivil = () =>
  applyDecorators(Matches(/^\d{4}-\d{2}-\d{2}$/), IsDateString({ strict: true }));
class EmailDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
export class LoginDto extends EmailDto {
  @IsString() @Length(1, 256) senha!: string;
}
export class NovoUsuario extends EmailDto {
  @aparar() @Length(1, 120) nome!: string;
  @IsString() @Length(12, 256) senha!: string;
  @IsIn(perfis) perfil!: Perfil;
}
export class AlterarUsuario {
  @opcional() @IsIn(perfis) perfil?: Perfil;
  @opcional() @IsBoolean() ativo?: boolean;
  @IsInt() @Min(1) versao!: number;
  @aparar() @Length(1, 300) motivo!: string;
}
const numero = () =>
  Transform(({ value }) => (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value));
export class Pagina {
  @numero() @IsInt() @Min(1) @Max(10000000) pagina = 1;
  @numero() @IsInt() @Min(1) @Max(100) limite = 25;
}
export class ListarUsuarios extends Pagina {
  @Matches(/^(nome|email)$/) ordenar = 'nome';
}
