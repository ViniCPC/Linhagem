import { Controller, Get, Module, Param, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { FiltroPainel } from './dto';
import { RelatoriosService } from './relatorios.service';

@Controller()
class RelatoriosController {
  constructor(private readonly relatorios: RelatoriosService) {}
  @Get('painel') @Acesso('LOGADO') painel(@Query() q: FiltroPainel) {
    return this.relatorios.painel(q);
  }
  // Cada tipo valida os próprios filtros. O serviço escolhe a classe.
  @Get('relatorios/:tipo') @Acesso('LOGADO') consultar(
    @Param('tipo') tipo: string,
    @Query() filtros: Record<string, unknown>,
  ) {
    return this.relatorios.consultar(tipo, filtros);
  }
  @Get('relatorios/:tipo/csv') @Acesso(['ADMIN']) async exportar(
    @Param('tipo') tipo: string,
    @Query() filtros: Record<string, unknown>,
    @Req() req: Pedido,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { nome, linhas, conteudo } = await this.relatorios.exportar(tipo, filtros, req);
    res.attachment(nome);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'X-Total-Linhas': String(linhas) });
    return conteudo;
  }
}
@Module({ controllers: [RelatoriosController], providers: [RelatoriosService] })
export class RelatoriosModule {}
