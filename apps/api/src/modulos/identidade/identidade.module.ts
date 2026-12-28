import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { SessoesService } from './sessoes.service';
import { AcessoGuard } from './acesso.guard';
@Module({
  controllers: [AuthController, UsuariosController],
  providers: [UsuariosService, SessoesService, { provide: APP_GUARD, useClass: AcessoGuard }],
})
export class IdentidadeModule {}
