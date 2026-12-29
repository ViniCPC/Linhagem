import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { Pagina } from '../identidade/dto';
import { AlterarAnimal, ArquivarAnimal, Busca, CriarAnimal, Filiacao, ReativarAnimal } from './dto';
import { AnimaisService } from './animais.service';
import { NascimentosService } from './nascimentos.service';
@Controller('animais')
class AnimaisController {
  constructor(private readonly animais: AnimaisService) {}
  @Get() @Acesso('LOGADO') listar(@Query() q: Busca) {
    return this.animais.listar(q);
  }
  @Get(':id') @Acesso('LOGADO') ficha(@Param('id', ParseUUIDPipe) id: string) {
    return this.animais.ficha(id);
  }
  @Get(':id/historico') @Acesso('LOGADO') historico(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: Pagina,
  ) {
    return this.animais.historico(id, q);
  }
  @Get(':id/ancestrais') @Acesso('LOGADO') ancestrais(@Param('id', ParseUUIDPipe) id: string) {
    return this.animais.ancestrais(id);
  }
  @Put(':id/filiacao') @Acesso(['ADMIN']) filiar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Filiacao,
    @Req() req: Pedido,
  ) {
    return this.animais.filiar(id, dto, req);
  }
  @Post() @Acesso(['ADMIN', 'OPERADOR']) criar(@Body() dto: CriarAnimal, @Req() req: Pedido) {
    return this.animais.criar(dto, req);
  }
  @Patch(':id') @Acesso(['ADMIN']) alterar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AlterarAnimal,
    @Req() req: Pedido,
  ) {
    return this.animais.alterar(id, dto, req);
  }
  @Post(':id/arquivar') @HttpCode(200) @Acesso(['ADMIN']) arquivar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArquivarAnimal,
    @Req() req: Pedido,
  ) {
    return this.animais.arquivar(id, dto, req);
  }
  @Post(':id/reativar') @HttpCode(200) @Acesso(['ADMIN']) reativar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReativarAnimal,
    @Req() req: Pedido,
  ) {
    return this.animais.reativar(id, dto, req);
  }
}
@Module({
  controllers: [AnimaisController],
  providers: [AnimaisService, NascimentosService],
  exports: [AnimaisService, NascimentosService],
})
export class RebanhoModule {}
