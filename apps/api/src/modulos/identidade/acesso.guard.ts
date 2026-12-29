import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { cookieEntrada, cookieSessao, origem, versao } from '../../plataforma/config';
import { falha, type Pedido } from '../../plataforma/http';
import type { Perfil } from '../../plataforma/schema';
import { coincide, csrf, lerCookie, resumo } from './tokens';
import { semSessao, SessoesService } from './sessoes.service';
type Politica = 'PUBLICO' | 'LOGIN' | 'LOGADO' | readonly Perfil[];
export const Acesso = (p: Politica) => SetMetadata('politica', p);

@Injectable()
export class AcessoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessoes: SessoesService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Pedido>();
    const regra = this.reflector.getAllAndOverride<Politica>('politica', [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const escrita = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (regra === 'PUBLICO' && !escrita) return true;
    const token = lerCookie(req, cookieSessao);
    if (regra !== 'LOGIN') {
      if (!token) throw semSessao();
      const { ator, validade } = await this.sessoes.consultar(token);
      req.ator = ator;
      ctx
        .switchToHttp()
        .getResponse<Response>()
        .set({ 'X-Sessao-Expira': validade.toISOString(), 'X-Versao': versao });
      req.resumo = resumo(token);
      if (regra !== 'LOGADO' && !(Array.isArray(regra) && regra.includes(req.ator.perfil)))
        throw falha(403, 'SEM_PERMISSAO', 'Seu perfil não permite esta ação.');
    }
    if (escrita) {
      const esperado = regra === 'LOGIN' ? lerCookie(req, cookieEntrada) : token && csrf(token);
      if (req.get('origin') !== origem || !coincide(esperado, req.get('x-csrf-token')))
        throw falha(403, 'ORIGEM_OU_CSRF', 'Atualize a página e tente novamente.');
    }
    return true;
  }
}
