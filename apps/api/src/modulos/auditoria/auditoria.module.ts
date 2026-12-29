import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { IsIn, IsUUID, Matches } from 'class-validator';
import { Banco } from '../../plataforma/banco';
import { falha } from '../../plataforma/http';
import { auditoria, usuarios } from '../../plataforma/schema';
import { inicioDoDia, somarDias } from '../../plataforma/tempo';
import { Acesso } from '../identidade/acesso.guard';
import { DataCivil, opcional, Pagina } from '../identidade/dto';

const nome = /^[A-Za-z_]{1,60}$/;
class BuscarAuditoria extends Pagina {
  @opcional() @Matches(nome) entidade?: string;
  @opcional() @IsUUID() entidadeId?: string;
  @opcional() @Matches(nome) acao?: string;
  @opcional() @IsUUID() autorId?: string;
  @opcional() @DataCivil() de?: string;
  @opcional() @DataCivil() ate?: string;
  @IsIn(['recentes', 'antigas']) ordenar = 'recentes';
}
@Injectable()
class AuditoriaService {
  constructor(private readonly banco: Banco) {}
  listar(q: BuscarAuditoria) {
    if (q.de && q.ate && q.de > q.ate)
      throw falha(400, 'INTERVALO_INVALIDO', 'A data inicial deve vir antes da final.', 'de');
    const onde = and(
      q.entidade ? eq(auditoria.entidade, q.entidade) : undefined,
      q.entidadeId ? eq(auditoria.entidadeId, q.entidadeId) : undefined,
      q.acao ? eq(auditoria.acao, q.acao) : undefined,
      q.autorId ? eq(auditoria.autorId, q.autorId) : undefined,
      // As datas são dias da fazenda e as duas entram no período.
      q.de ? sql`${auditoria.instante} >= ${inicioDoDia(q.de)}` : undefined,
      q.ate ? sql`${auditoria.instante} < ${inicioDoDia(somarDias(q.ate, 1))}` : undefined,
    );
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select({
            id: auditoria.id,
            instante: auditoria.instante,
            autorId: auditoria.autorId,
            autor: usuarios.nome,
            entidade: auditoria.entidade,
            entidadeId: auditoria.entidadeId,
            acao: auditoria.acao,
            motivo: auditoria.motivo,
            detalhes: auditoria.detalhes,
          })
          .from(auditoria)
          .leftJoin(usuarios, eq(auditoria.autorId, usuarios.id))
          .where(onde)
          .orderBy(
            ...(q.ordenar === 'antigas'
              ? [auditoria.instante, auditoria.id]
              : [desc(auditoria.instante), desc(auditoria.id)]),
          )
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(auditoria).where(onde);
        return { itens, total, pagina: q.pagina, limite: q.limite };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
@Acesso(['ADMIN'])
@Controller('auditoria')
class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}
  @Get() listar(@Query() q: BuscarAuditoria) {
    return this.auditoria.listar(q);
  }
}
@Module({ controllers: [AuditoriaController], providers: [AuditoriaService] })
export class AuditoriaModule {}
