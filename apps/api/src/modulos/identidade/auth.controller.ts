import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { cookieEntrada, cookieSessao, opcoesCookie } from '../../plataforma/config';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from './acesso.guard';
import { LoginDto } from './dto';
import { SessoesService } from './sessoes.service';
import { aleatorio, csrf, lerCookie } from './tokens';
@Controller('auth')
export class AuthController {
  constructor(private readonly sessoes: SessoesService) {}
  @Get('csrf')
  @Acesso('PUBLICO')
  desafio(@Res({ passthrough: true }) res: Response) {
    const token = aleatorio();
    res.cookie(cookieEntrada, token, { ...opcoesCookie, maxAge: 10 * 60 * 1000 });
    return { csrfToken: token };
  }
  @Post('login')
  @HttpCode(200)
  @Acesso('LOGIN')
  async entrar(@Body() dto: LoginDto, @Req() req: Pedido, @Res({ passthrough: true }) res: Response) {
    const { conta, token, validade } = await this.sessoes.entrar(
      dto,
      req.socket.remoteAddress || 'local',
      lerCookie(req, cookieSessao),
    );
    res.setHeader('X-Sessao-Expira', validade.toISOString());
    res.clearCookie(cookieEntrada, opcoesCookie);
    res.cookie(cookieSessao, token, opcoesCookie);
    res.setHeader('X-CSRF-Token', csrf(token));
    return conta;
  }
  @Get('eu')
  @Acesso('LOGADO')
  eu(@Req() req: Pedido, @Res({ passthrough: true }) res: Response) {
    res.setHeader('X-CSRF-Token', csrf(lerCookie(req, cookieSessao)!));
    return req.ator;
  }
  @Post('logout')
  @HttpCode(204)
  @Acesso('LOGADO')
  async sair(@Req() req: Pedido, @Res({ passthrough: true }) res: Response) {
    await this.sessoes.sair(req.resumo, req.ator.id);
    res.clearCookie(cookieSessao, opcoesCookie);
  }
}
