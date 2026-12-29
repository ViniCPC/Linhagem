import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  PipeTransform,
  ValidationPipe,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Perfil } from './schema';
export type Ator = { id: string; nome: string; perfil: Perfil };
export interface Pedido extends Request {
  requisicaoId: string;
  ator: Ator;
  resumo: string;
}
export function falha(status: number, codigo: string, mensagem: string, campo?: string): HttpException {
  return new HttpException({ codigo, mensagem, ...(campo ? { campo } : {}) }, status);
}
export function identificar(req: Pedido, res: Response, next: NextFunction) {
  req.requisicaoId = randomUUID();
  res.set({
    'X-Request-Id': req.requisicaoId,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  next();
}
// O PostgreSQL recusa o caractere nulo em textos. Rejeite antes de chegar ao banco.
export class SemNulos implements PipeTransform {
  transform(valor: unknown) {
    if (typeof valor === 'object' && valor !== null)
      for (const [campo, v] of Object.entries(valor))
        if (typeof v === 'string' && v.includes('\0'))
          throw falha(400, 'ENTRADA_INVALIDA', 'Confira os campos informados.', campo);
    return valor;
  }
}
export const validacao = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  forbidUnknownValues: true,
  validationError: { target: false, value: false },
  exceptionFactory: (erros) =>
    falha(400, 'ENTRADA_INVALIDA', 'Confira os campos informados.', erros[0]?.property),
});
@Catch()
export class Erros implements ExceptionFilter {
  catch(erro: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Pedido>();
    const res = ctx.getResponse<Response>();
    // O leitor de corpo do Express recusa requisições grandes antes do NestJS.
    const excedeu = (erro as { type?: unknown } | null)?.type === 'entity.too.large';
    const tratado = excedeu
      ? falha(413, 'CORPO_GRANDE', 'Os dados enviados excedem o tamanho permitido.')
      : erro;
    const status = tratado instanceof HttpException ? tratado.getStatus() : 500;
    const info = tratado instanceof HttpException ? tratado.getResponse() : null;
    const conhecido = typeof info === 'object' && info !== null && 'codigo' in info;
    if (status >= 500) console.error(JSON.stringify({ requisicaoId: req.requisicaoId, status }));
    res.status(status).json({
      ...(conhecido
        ? info
        : {
            codigo: status === 404 ? 'NAO_ENCONTRADO' : 'FALHA_REQUISICAO',
            mensagem:
              status === 404 ? 'Recurso não encontrado.' : 'Não foi possível concluir a solicitação.',
          }),
      requisicaoId: req.requisicaoId,
    });
  }
}
