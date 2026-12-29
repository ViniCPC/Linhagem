import { Transform } from 'class-transformer';
import { IsUUID, Length } from 'class-validator';
import { opcional, Pagina } from '../identidade/dto';

/** Descarta pastas e caracteres de controle. O nome serve só para exibição e download. */
const nomeDeArquivo = (s: string) =>
  s
    .split(/[\\/]/)
    .pop()!
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
export class ListarDocumentos extends Pagina {
  @opcional() @IsUUID() animalId?: string;
  @opcional() @IsUUID() loteId?: string;
}
export class EnviarDocumento {
  @opcional() @IsUUID() animalId?: string;
  @opcional() @IsUUID() loteId?: string;
  @Transform(({ value }) => (typeof value === 'string' ? nomeDeArquivo(value) : value))
  @Length(1, 200)
  nome!: string;
}
