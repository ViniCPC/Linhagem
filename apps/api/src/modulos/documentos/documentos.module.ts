import {
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Pedido } from '../../plataforma/http';
import { Acesso } from '../identidade/acesso.guard';
import { DocumentosService } from './documentos.service';
import { EnviarDocumento, ListarDocumentos } from './dto';

/** O perfil CONSULTA não acessa anexos. O guarda recusa antes de procurar o documento. */
@Acesso(['ADMIN', 'OPERADOR'])
@Controller('documentos')
class DocumentosController {
  constructor(private readonly documentos: DocumentosService) {}
  @Get() listar(@Query() q: ListarDocumentos) {
    return this.documentos.listar(q);
  }
  @Post() async enviar(@Query() q: EnviarDocumento, @Req() req: Pedido) {
    try {
      return await this.documentos.enviar(q, req);
    } finally {
      // Descarta o restante de um envio recusado para que a resposta chegue ao navegador.
      req.resume();
    }
  }
  @Get(':id/arquivo') async baixar(
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { documento, conteudo } = await this.documentos.abrir(id);
    res.attachment(documento.nome);
    res.set({ 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return new StreamableFile(conteudo, { type: documento.tipo, length: documento.tamanho });
  }
}
@Module({ controllers: [DocumentosController], providers: [DocumentosService] })
export class DocumentosModule {}
