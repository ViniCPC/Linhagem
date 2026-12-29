import {
  Body,
  Controller,
  Get,
  Headers,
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
import {
  AlterarLote,
  Conciliar,
  Consulta,
  Estornar,
  ListarLotes,
  NovoFornecedor,
  NovoLote,
  NovoMovimento,
  NovoTouro,
} from './dto';
import { LotesRepository } from './repositories/lotes.repository';
import { CatalogoService } from './services/catalogo.service';
import { ConciliacaoService } from './services/conciliacao.service';
import { LotesService } from './services/lotes.service';
import { MovimentacoesService } from './services/movimentacoes.service';

const Id = () => Param('id', ParseUUIDPipe);
const Chave = () => Headers('idempotency-key');
@Controller()
class CatalogoController {
  constructor(private readonly catalogo: CatalogoService) {}
  @Get('fornecedores') @Acesso('LOGADO') fornecedores(@Query() q: Consulta) {
    return this.catalogo.fornecedores(q);
  }
  @Post('fornecedores') @Acesso(['ADMIN', 'OPERADOR']) criarFornecedor(
    @Body() dto: NovoFornecedor,
    @Req() req: Pedido,
  ) {
    return this.catalogo.criarFornecedor(dto, req);
  }
  @Get('touros') @Acesso('LOGADO') touros(@Query() q: Consulta) {
    return this.catalogo.touros(q);
  }
  @Post('touros') @Acesso(['ADMIN', 'OPERADOR']) criarTouro(@Body() dto: NovoTouro, @Req() req: Pedido) {
    return this.catalogo.criarTouro(dto, req);
  }
}
@Controller()
class LotesController {
  constructor(
    private readonly lotes: LotesService,
    private readonly movimentacoes: MovimentacoesService,
    private readonly conciliacao: ConciliacaoService,
  ) {}
  @Get('lotes') @Acesso('LOGADO') listar(@Query() q: ListarLotes) {
    return this.lotes.listar(q);
  }
  @Post('lotes') @Acesso(['ADMIN', 'OPERADOR']) criar(@Body() dto: NovoLote, @Req() req: Pedido) {
    return this.lotes.criar(dto, req);
  }
  @Get('lotes/:id') @Acesso('LOGADO') detalhar(@Id() id: string) {
    return this.lotes.detalhar(id);
  }
  @Patch('lotes/:id') @Acesso(['ADMIN']) alterar(
    @Id() id: string,
    @Body() dto: AlterarLote,
    @Req() req: Pedido,
  ) {
    return this.lotes.alterar(id, dto, req);
  }
  @Get('lotes/:id/movimentos') @Acesso('LOGADO') extrato(@Id() id: string, @Query() q: Pagina) {
    return this.movimentacoes.extrato(id, q);
  }
  // O serviço restringe os ajustes ao ADMIN.
  @Post('lotes/:id/movimentos') @Acesso(['ADMIN', 'OPERADOR']) lancar(
    @Id() id: string,
    @Body() dto: NovoMovimento,
    @Chave() chave: string | undefined,
    @Req() req: Pedido,
  ) {
    return this.movimentacoes.lancar(id, dto, chave, req);
  }
  @Post('lotes/:id/conciliar') @Acesso(['ADMIN']) conciliar(
    @Id() id: string,
    @Body() dto: Conciliar,
    @Chave() chave: string | undefined,
    @Req() req: Pedido,
  ) {
    return this.conciliacao.conciliar(id, dto, chave, req);
  }
  @Post('movimentos/:id/estornar') @Acesso(['ADMIN']) estornar(
    @Id() id: string,
    @Body() dto: Estornar,
    @Chave() chave: string | undefined,
    @Req() req: Pedido,
  ) {
    return this.movimentacoes.estornar(id, dto, chave, req);
  }
}
@Module({
  imports: [RebanhoModule],
  controllers: [CatalogoController, LotesController],
  providers: [CatalogoService, LotesService, MovimentacoesService, ConciliacaoService, LotesRepository],
  // Outros módulos mexem no estoque só por aqui.
  exports: [MovimentacoesService],
})
export class EstoqueModule {}
