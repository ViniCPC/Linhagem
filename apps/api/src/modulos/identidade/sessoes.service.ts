import { Injectable } from '@nestjs/common';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { verify } from 'argon2';
import { Banco } from '../../plataforma/banco';
import { sessoes, usuarios, tentativas } from '../../plataforma/schema';
import { falha } from '../../plataforma/http';
import { aleatorio, resumo, senhaHash } from './tokens';
import { LoginDto } from './dto';
import { auditar } from '../auditoria/auditoria';

const agora = sql`clock_timestamp()`;
const invalido = () => falha(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
export const semSessao = () => falha(401, 'SESSAO_INVALIDA', 'Entre novamente para acessar o sistema.');

@Injectable()
export class SessoesService {
  private readonly hashFicticio = senhaHash(aleatorio());
  constructor(private readonly banco: Banco) {}
  private async limitar(ip: string, email: string) {
    const excedeu = await this.banco.db.transaction(async (tx) => {
      await tx.delete(tentativas).where(lt(tentativas.expiraEm, agora));
      for (const [chave, limite] of [
        [`ip:${ip}`, 40],
        [`conta:${email}`, 10],
      ] as const) {
        const [atual] = await tx
          .insert(tentativas)
          .values({ chave: resumo(chave), quantidade: 1, expiraEm: sql`now()+interval '15 minutes'` })
          .onConflictDoUpdate({
            target: tentativas.chave,
            set: { quantidade: sql`${tentativas.quantidade}+1` },
          })
          .returning({ quantidade: tentativas.quantidade });
        if (atual.quantidade > limite) return true;
      }
      return false;
    });
    if (excedeu)
      throw falha(
        429,
        'LIMITE_TENTATIVAS',
        'Limite de tentativas atingido. Tente novamente em 15 minutos.',
      );
  }
  async entrar(dto: LoginDto, ip: string, anterior?: string) {
    await this.limitar(ip, dto.email);
    const [usuario] = await this.banco.db.select().from(usuarios).where(eq(usuarios.email, dto.email));
    const valido = await verify(usuario?.senhaHash ?? (await this.hashFicticio), dto.senha);
    if (!valido || !usuario?.ativo) throw invalido();
    return this.banco.db.transaction(async (tx) => {
      const [conta] = await tx
        .select({ id: usuarios.id, nome: usuarios.nome, perfil: usuarios.perfil })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.id, usuario.id),
            eq(usuarios.ativo, true),
            eq(usuarios.versao, usuario.versao),
          ),
        )
        .for('share');
      if (!conta) throw invalido();
      const token = aleatorio();
      if (anterior) await tx.delete(sessoes).where(eq(sessoes.resumo, resumo(anterior)));
      await tx.delete(sessoes).where(lt(sessoes.expiraEm, agora));
      const [inserida] = await tx
        .insert(sessoes)
        .values({ resumo: resumo(token), usuarioId: conta.id, expiraEm: sql`now()+interval '8 hours'` })
        .returning({ atividade: sessoes.ultimaAtividade });
      await auditar(tx, conta.id, 'usuarios', conta.id, 'LOGIN', 'Entrada no sistema');
      return { conta, token, validade: new Date(inserida.atividade.getTime() + 30 * 60000) };
    });
  }
  async consultar(token: string) {
    const [sessao] = await this.banco.db
      .update(sessoes)
      .set({ ultimaAtividade: agora })
      .from(usuarios)
      .where(
        and(
          eq(sessoes.resumo, resumo(token)),
          eq(sessoes.usuarioId, usuarios.id),
          eq(usuarios.ativo, true),
          gt(sessoes.expiraEm, agora),
          gt(sessoes.ultimaAtividade, sql`clock_timestamp()-interval '30 minutes'`),
        ),
      )
      .returning({
        id: usuarios.id,
        nome: usuarios.nome,
        perfil: usuarios.perfil,
        expira: sessoes.expiraEm,
        atividade: sessoes.ultimaAtividade,
      });
    if (!sessao) throw semSessao();
    const { expira, atividade, ...ator } = sessao;
    return { ator, validade: new Date(Math.min(expira.getTime(), atividade.getTime() + 30 * 60000)) };
  }
  async sair(digest: string, id: string) {
    await this.banco.db.transaction(async (tx) => {
      await tx.delete(sessoes).where(eq(sessoes.resumo, digest));
      await auditar(tx, id, 'usuarios', id, 'LOGOUT', 'Saída do sistema');
    });
  }
}
