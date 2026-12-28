import {
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Length } from 'class-validator';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { aparar } from '../identidade/dto';
import { RebanhoModule } from '../rebanho/rebanho.module';
import { modelo } from './csv';
import { ImportacoesService } from './importacoes.service';

class Envio {
  @aparar() @Length(1, 120) arquivo = 'animais.csv';
}
@Acesso(['ADMIN'])
@Controller('importacoes')
class ImportacoesController {
  constructor(private readonly importacoes: ImportacoesService) {}
  @Get('modelo')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="modelo-animais.csv"')
  baixarModelo() {
    return modelo;
  }
  @Post() previa(@Query() q: Envio, @Req() req: Pedido) {
    return this.importacoes.previa(req.body, q.arquivo, req);
  }
  @Get(':id') consultar(@Param('id', ParseUUIDPipe) id: string, @Req() req: Pedido) {
    return this.importacoes.consultar(id, req);
  }
  @Post(':id/confirmar') @HttpCode(200) confirmar(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Pedido,
  ) {
    return this.importacoes.confirmar(id, req);
  }
}
@Module({
  imports: [RebanhoModule],
  controllers: [ImportacoesController],
  providers: [ImportacoesService],
})
export class ImportacaoModule {}
