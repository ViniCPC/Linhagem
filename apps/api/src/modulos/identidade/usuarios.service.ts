import { Injectable } from '@nestjs/common';
import { and, count, eq, sql } from 'drizzle-orm';
import { Banco, type Transacao } from '../../plataforma/banco';
import { sessoes, usuarios, type Perfil } from '../../plataforma/schema';
import { falha, type Pedido } from '../../plataforma/http';
import { auditar } from '../auditoria/auditoria';
import { AlterarUsuario, ListarUsuarios, NovoUsuario } from './dto';
import { senhaHash } from './tokens';
import { semSessao } from './sessoes.service';

const campos = {
  id: usuarios.id,
  nome: usuarios.nome,
  email: usuarios.email,
  perfil: usuarios.perfil,
  ativo: usuarios.ativo,
  versao: usuarios.versao,
};
export async function confirmarEscrita(tx: Transacao, req: Pedido, perfis: readonly Perfil[]) {
  const [ator] = await tx
    .select({ perfil: usuarios.perfil })
    .from(usuarios)
    .where(and(eq(usuarios.id, req.ator.id), eq(usuarios.ativo, true)))
    .for('share');
  if (!ator) throw semSessao();
  const [sessao] = await tx
    .select({ id: sessoes.usuarioId })
    .from(sessoes)
    .where(
      and(
        eq(sessoes.resumo, req.resumo),
        eq(sessoes.usuarioId, req.ator.id),
        sql`${sessoes.expiraEm}>now() and ${sessoes.ultimaAtividade}>now()-interval '30 minutes'`,
      ),
    )
    .for('share');
  if (!sessao) throw semSessao();
  if (!perfis.includes(ator.perfil))
    throw falha(403, 'SEM_PERMISSAO', 'Seu perfil não permite esta ação.');
}
@Injectable()
export class UsuariosService {
  constructor(private readonly banco: Banco) {}
  listar(q: ListarUsuarios) {
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select(campos)
          .from(usuarios)
          .orderBy(q.ordenar === 'email' ? usuarios.email : usuarios.nome, usuarios.id)
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(usuarios);
        return { itens, total, pagina: q.pagina, limite: q.limite };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async criar(dto: NovoUsuario, req?: Pedido) {
    const hash = await senhaHash(dto.senha);
    return this.banco.db.transaction(async (tx) => {
      // Serializa o primeiro administrador e todas as alterações de acesso.
      await tx.execute(sql`select pg_advisory_xact_lock(41012001)`);
      if (req) await confirmarEscrita(tx, req, ['ADMIN']);
      else {
        const [existe] = await tx
          .select({ id: usuarios.id })
          .from(usuarios)
          .where(and(eq(usuarios.perfil, 'ADMIN'), eq(usuarios.ativo, true)))
          .limit(1);
        if (existe || dto.perfil !== 'ADMIN')
          throw falha(409, 'ADMIN_EXISTENTE', 'O primeiro administrador já foi criado.');
      }
      const [novo] = await tx
        .insert(usuarios)
        .values({ nome: dto.nome, email: dto.email, perfil: dto.perfil, senhaHash: hash })
        .onConflictDoNothing()
        .returning(campos);
      if (!novo) throw falha(409, 'EMAIL_EM_USO', 'Já existe uma conta com este e-mail.', 'email');
      await auditar(
        tx,
        req?.ator.id ?? novo.id,
        'usuarios',
        novo.id,
        'CRIACAO',
        req ? 'Criação de acesso' : 'Criação local do primeiro administrador',
        { perfil: novo.perfil },
      );
      return novo;
    });
  }
  alterar(id: string, dto: AlterarUsuario, req: Pedido) {
    if (dto.perfil === undefined && dto.ativo === undefined)
      throw falha(400, 'ALTERACAO_VAZIA', 'Informe o perfil ou o estado da conta.');
    return this.banco.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(41012001)`);
      await confirmarEscrita(tx, req, ['ADMIN']);
      const [antigo] = await tx.select(campos).from(usuarios).where(eq(usuarios.id, id)).for('update');
      if (!antigo) throw falha(404, 'USUARIO_AUSENTE', 'Usuário não encontrado.');
      if (antigo.versao !== dto.versao)
        throw falha(409, 'VERSAO_DESATUALIZADA', 'A conta mudou. Consulte a versão atual.');
      if (
        antigo.ativo &&
        antigo.perfil === 'ADMIN' &&
        (dto.ativo === false || (dto.perfil && dto.perfil !== 'ADMIN'))
      ) {
        const [{ total }] = await tx
          .select({ total: count() })
          .from(usuarios)
          .where(and(eq(usuarios.ativo, true), eq(usuarios.perfil, 'ADMIN')));
        if (total === 1) throw falha(409, 'ULTIMO_ADMIN', 'Mantenha pelo menos um administrador ativo.');
      }
      const [novo] = await tx
        .update(usuarios)
        .set({ ativo: dto.ativo, perfil: dto.perfil, versao: antigo.versao + 1 })
        .where(and(eq(usuarios.id, id), eq(usuarios.versao, dto.versao)))
        .returning(campos);
      await tx.delete(sessoes).where(eq(sessoes.usuarioId, id));
      await auditar(tx, req.ator.id, 'usuarios', id, 'ALTERACAO', dto.motivo, {
        antes: { perfil: antigo.perfil, ativo: antigo.ativo },
        depois: { perfil: novo.perfil, ativo: novo.ativo },
      });
      return novo;
    });
  }
}
