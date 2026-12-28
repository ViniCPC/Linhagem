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
  Query,
  Req,
} from '@nestjs/common';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { RebanhoModule } from '../rebanho/rebanho.module';
import {
  AbrirLactacao,
  CorrigirLactacao,
  CorrigirProducao,
  CorrigirTanque,
  DescartarPendencia,
  InformarPendencia,
  LancarProducao,
  LancarTanque,
  Periodo,
} from './dto';
import { LactacoesService } from './lactacoes.service';
import { MedicoesService } from './medicoes.service';

const Id = () => Param('id', ParseUUIDPipe);
@Controller()
class LactacoesController {
  constructor(private readonly lactacoes: LactacoesService) {}
  @Get('animais/:id/lactacoes') @Acesso('LOGADO') listar(@Id() id: string) {
    return this.lactacoes.listar(id);
  }
  @Post('animais/:id/lactacoes') @Acesso(['ADMIN', 'OPERADOR']) abrir(
    @Id() id: string,
    @Body() dto: AbrirLactacao,
    @Req() req: Pedido,
  ) {
    return this.lactacoes.abrir(id, dto, req);
  }
  @Post('animais/:id/lactacao-pendente') @Acesso(['ADMIN', 'OPERADOR']) informar(
    @Id() id: string,
    @Body() dto: InformarPendencia,
    @Req() req: Pedido,
  ) {
    return this.lactacoes.informarPendencia(id, dto, req);
  }
  @Post('animais/:id/lactacao-pendente/descartar') @HttpCode(200) @Acesso(['ADMIN']) descartar(
    @Id() id: string,
    @Body() dto: DescartarPendencia,
    @Req() req: Pedido,
  ) {
    return this.lactacoes.descartarPendencia(id, dto, req);
  }
  @Get('lactacoes/resumo') @Acesso('LOGADO') resumo() {
    return this.lactacoes.resumo();
  }
  // O serviço limita o OPERADOR ao fechamento de um período em aberto.
  @Patch('lactacoes/:id') @Acesso(['ADMIN', 'OPERADOR']) corrigir(
    @Id() id: string,
    @Body() dto: CorrigirLactacao,
    @Req() req: Pedido,
  ) {
    return this.lactacoes.corrigir(id, dto, req);
  }
}
@Controller()
class MedicoesController {
  constructor(private readonly medicoes: MedicoesService) {}
  @Get('animais/:id/producoes') @Acesso('LOGADO') producoes(@Id() id: string, @Query() q: Periodo) {
    return this.medicoes.producoes(id, q);
  }
  @Post('animais/:id/producoes') @Acesso(['ADMIN', 'OPERADOR']) lancar(
    @Id() id: string,
    @Body() dto: LancarProducao,
    @Req() req: Pedido,
  ) {
    return this.medicoes.lancarProducao(id, dto, req);
  }
  @Patch('producoes/:id') @Acesso(['ADMIN']) corrigir(
    @Id() id: string,
    @Body() dto: CorrigirProducao,
    @Req() req: Pedido,
  ) {
    return this.medicoes.corrigirProducao(id, dto, req);
  }
  @Get('tanque') @Acesso('LOGADO') tanque(@Query() q: Periodo) {
    return this.medicoes.tanque(q);
  }
  @Post('tanque') @Acesso(['ADMIN', 'OPERADOR']) lancarTanque(
    @Body() dto: LancarTanque,
    @Req() req: Pedido,
  ) {
    return this.medicoes.lancarTanque(dto, req);
  }
  @Patch('tanque/:id') @Acesso(['ADMIN']) corrigirTanque(
    @Id() id: string,
    @Body() dto: CorrigirTanque,
    @Req() req: Pedido,
  ) {
    return this.medicoes.corrigirTanque(id, dto, req);
  }
}
@Module({
  imports: [RebanhoModule],
  controllers: [LactacoesController, MedicoesController],
  providers: [LactacoesService, MedicoesService],
})
export class ProducaoModule {}
