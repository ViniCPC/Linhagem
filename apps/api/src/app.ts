import 'reflect-metadata';
import { Controller, Get, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Banco, BancoModule } from './plataforma/banco';
import { Erros, falha, identificar, SemNulos } from './plataforma/http';
import { Acesso } from './modulos/identidade/acesso.guard';
import { IdentidadeModule } from './modulos/identidade/identidade.module';
import { limiteBytes } from './modulos/importacao/csv';
import { EstoqueModule } from './modulos/estoque/estoque.module';
import { ImportacaoModule } from './modulos/importacao/importacao.module';
import { ProducaoModule } from './modulos/producao/producao.module';
import { ReproducaoModule } from './modulos/reproducao/reproducao.module';
import { SanidadeModule } from './modulos/sanidade/sanidade.module';
import { RebanhoModule } from './modulos/rebanho/rebanho.module';
@Controller('saude')
class SaudeController {
  constructor(private readonly banco: Banco) {}
  @Get() @Acesso('PUBLICO') async saude() {
    try {
      await this.banco.pool.query('select 1');
      return { estado: 'disponivel' };
    } catch {
      throw falha(503, 'INDISPONIVEL', 'Serviço temporariamente indisponível.');
    }
  }
}
@Module({
  imports: [
    BancoModule,
    IdentidadeModule,
    RebanhoModule,
    ImportacaoModule,
    ProducaoModule,
    SanidadeModule,
    EstoqueModule,
    ReproducaoModule,
  ],
  controllers: [SaudeController],
})
class AppModule {}
export async function criarApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  app.set('x-powered-by', false);
  app.setGlobalPrefix('api/v1');
  app.use(identificar);
  app.useBodyParser('raw', { type: 'text/csv', limit: limiteBytes });
  app.useGlobalPipes(
    new SemNulos(),
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      validationError: { target: false, value: false },
      exceptionFactory: (erros) =>
        falha(400, 'ENTRADA_INVALIDA', 'Confira os campos informados.', erros[0]?.property),
    }),
  );
  app.useGlobalFilters(new Erros());
  return app;
}
