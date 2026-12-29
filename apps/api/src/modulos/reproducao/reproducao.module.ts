import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Pedido } from '../../plataforma/http';
import { EstoqueModule } from '../estoque/estoque.module';
import { Acesso } from '../identidade/acesso.guard';
import { RebanhoModule } from '../rebanho/rebanho.module';
import {
  BuscarInseminacoes,
  BuscarPartos,
  CancelarInseminacao,
  CancelarParto,
  NovaInseminacao,
  NovoParto,
  NovoResultado,
} from './dto';
import { InseminacoesService } from './inseminacoes.service';
import { PartosService } from './partos.service';

const Id = () => Param('id', ParseUUIDPipe);
@Controller('inseminacoes')
class InseminacoesController {
  constructor(private readonly inseminacoes: InseminacoesService) {}
  @Get() @Acesso('LOGADO') listar(@Query() q: BuscarInseminacoes) {
    return this.inseminacoes.listar(q);
  }
  @Get(':id') @Acesso('LOGADO') detalhar(@Id() id: string) {
    return this.inseminacoes.detalhar(id);
  }
  @Post() @Acesso(['ADMIN', 'OPERADOR']) registrar(
    @Body() dto: NovaInseminacao,
    @Headers('idempotency-key') chave: string | undefined,
    @Req() req: Pedido,
  ) {
    return this.inseminacoes.registrar(dto, chave, req);
  }
  @Post(':id/resultados') @Acesso(['ADMIN', 'OPERADOR']) incluirResultado(
    @Id() id: string,
    @Body() dto: NovoResultado,
    @Req() req: Pedido,
  ) {
    return this.inseminacoes.incluirResultado(id, dto, req);
  }
  @Post(':id/cancelar') @HttpCode(200) @Acesso(['ADMIN']) cancelar(
    @Id() id: string,
    @Body() dto: CancelarInseminacao,
    @Req() req: Pedido,
  ) {
    return this.inseminacoes.cancelar(id, dto, req);
  }
}
@Controller('partos')
class PartosController {
  constructor(private readonly partos: PartosService) {}
  @Get() @Acesso('LOGADO') listar(@Query() q: BuscarPartos) {
    return this.partos.listar(q);
  }
  @Post() @Acesso(['ADMIN', 'OPERADOR']) registrar(@Body() dto: NovoParto, @Req() req: Pedido) {
    return this.partos.registrar(dto, req);
  }
  @Post(':id/cancelar') @HttpCode(200) @Acesso(['ADMIN']) cancelar(
    @Id() id: string,
    @Body() dto: CancelarParto,
    @Req() req: Pedido,
  ) {
    return this.partos.cancelar(id, dto, req);
  }
}
@Module({
  imports: [RebanhoModule, EstoqueModule],
  controllers: [InseminacoesController, PartosController],
  providers: [InseminacoesService, PartosService],
})
export class ReproducaoModule {}
