import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from './acesso.guard';
import { AlterarUsuario, ListarUsuarios, NovoUsuario } from './dto';
import { UsuariosService } from './usuarios.service';
@Acesso(['ADMIN'])
@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly contas: UsuariosService) {}
  @Get() listar(@Query() q: ListarUsuarios) {
    return this.contas.listar(q);
  }
  @Post() criar(@Body() dto: NovoUsuario, @Req() req: Pedido) {
    return this.contas.criar(dto, req);
  }
  @Patch(':id') alterar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AlterarUsuario,
    @Req() req: Pedido,
  ) {
    return this.contas.alterar(id, dto, req);
  }
}
