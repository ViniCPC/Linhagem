import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { Pagina } from '../identidade/dto';
import { RebanhoModule } from '../rebanho/rebanho.module';
import { CorrigirOcorrencia, NovaOcorrencia } from './dto';
import { OcorrenciasService } from './ocorrencias.service';

@Controller()
class OcorrenciasController {
  constructor(private readonly ocorrencias: OcorrenciasService) {}
  @Get('animais/:id/ocorrencias') @Acesso('LOGADO') listar(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: Pagina,
  ) {
    return this.ocorrencias.listar(id, q);
  }
  @Post('animais/:id/ocorrencias') @Acesso(['ADMIN', 'OPERADOR']) incluir(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NovaOcorrencia,
    @Req() req: Pedido,
  ) {
    return this.ocorrencias.incluir(id, dto, req);
  }
  @Patch('ocorrencias/:id') @Acesso(['ADMIN']) corrigir(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrigirOcorrencia,
    @Req() req: Pedido,
  ) {
    return this.ocorrencias.corrigir(id, dto, req);
  }
}
@Module({
  imports: [RebanhoModule],
  controllers: [OcorrenciasController],
  providers: [OcorrenciasService],
})
export class SanidadeModule {}
