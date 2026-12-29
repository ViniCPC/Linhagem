import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Transacao } from '../../plataforma/banco';
import { falha } from '../../plataforma/http';
import { animais, type ParentescoAnterior } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { conferirFamilia, conferirPais, travarGenealogia } from './genealogia';
import { conferirLancamentos } from './lancamentos';

type Animal = typeof animais.$inferSelect;
interface Nascimento {
  maeId: string;
  /** Somente quando a equipe confirmou a paternidade. */
  paiId: string | null;
  data: string;
  /** Texto gravado como fonte da filiação. */
  fonte: string;
}
const parentesco = (a: Animal): ParentescoAnterior => ({
  paiId: a.paiId,
  maeId: a.maeId,
  nascimento: a.nascimento,
  filiacaoFonte: a.filiacaoFonte,
  filiacaoEm: a.filiacaoEm?.toISOString() ?? null,
});

/** Liga a ficha da cria a um parto, na transação de quem registra o parto. */
@Injectable()
export class NascimentosService {
  /** Primeira trava de quem altera filiação. Vem antes de qualquer outra escrita. */
  travar(tx: Transacao) {
    return travarGenealogia(tx);
  }
  /** Preenche o que falta na ficha e recusa o que contradiz. Devolve os dados anteriores. */
  async vincular(tx: Transacao, id: string, n: Nascimento, autorId: string) {
    const antes = await this.ler(tx, id);
    if (antes.origem !== 'REBANHO')
      throw falha(409, 'ANIMAL_EXTERNO', 'A cria precisa ter ficha no rebanho.', 'criaIds');
    const nome = [antes.brinco, antes.nome].filter(Boolean).join(' · ');
    if (antes.maeId && antes.maeId !== n.maeId)
      throw falha(409, 'FILIACAO_DIVERGENTE', `A ficha ${nome} já registra outra mãe.`, 'criaIds');
    if (n.paiId && antes.paiId && antes.paiId !== n.paiId)
      throw falha(409, 'FILIACAO_DIVERGENTE', `A ficha ${nome} já registra outro pai.`, 'criaIds');
    if (antes.nascimento && antes.nascimento !== n.data)
      throw falha(
        409,
        'NASCIMENTO_DIVERGENTE',
        `O nascimento na ficha ${nome} é diferente da data do parto.`,
        'criaIds',
      );
    const pais = { maeId: n.maeId, paiId: antes.paiId ?? n.paiId };
    await conferirPais(tx, id, pais);
    const mudouPais = pais.maeId !== antes.maeId || pais.paiId !== antes.paiId;
    let ficha = antes;
    if (mudouPais || !antes.nascimento)
      [ficha] = await tx
        .update(animais)
        .set({
          ...pais,
          nascimento: n.data,
          versao: antes.versao + 1,
          ...(mudouPais
            ? {
                filiacaoFonte: [antes.filiacaoFonte, n.fonte].filter(Boolean).join(' · ').slice(0, 200),
                filiacaoEm: new Date(),
              }
            : {}),
        })
        .where(eq(animais.id, id))
        .returning();
    const nomes = await conferirFamilia(tx, ficha);
    await conferirLancamentos(tx, ficha);
    if (ficha !== antes)
      await auditar(tx, autorId, 'animais', id, 'NASCIMENTO', n.fonte, {
        antes,
        depois: ficha,
        pais: nomes,
      });
    return parentesco(antes);
  }
  /** Desfaz somente o que o parto gravou. Mudanças feitas depois permanecem. */
  async desvincular(
    tx: Transacao,
    id: string,
    { anterior, paiId, motivo }: { anterior: ParentescoAnterior; paiId: string | null; motivo: string },
    autorId: string,
  ) {
    const antes = await this.ler(tx, id);
    // Mãe e nascimento não mudam enquanto o parto vale. O pai pode ter sido informado depois.
    const pai = antes.paiId === paiId ? anterior.paiId : antes.paiId;
    const voltou = pai === anterior.paiId;
    const semPais = !pai && !anterior.maeId;
    const novo = {
      paiId: pai,
      maeId: anterior.maeId,
      nascimento: anterior.nascimento,
      filiacaoFonte: voltou ? anterior.filiacaoFonte : semPais ? null : antes.filiacaoFonte,
      filiacaoEm: voltou
        ? anterior.filiacaoEm && new Date(anterior.filiacaoEm)
        : semPais
          ? null
          : antes.filiacaoEm,
    };
    if (novo.paiId === antes.paiId && novo.maeId === antes.maeId && novo.nascimento === antes.nascimento)
      return;
    const [depois] = await tx
      .update(animais)
      .set({ ...novo, filiacaoEm: novo.filiacaoEm || null, versao: antes.versao + 1 })
      .where(eq(animais.id, id))
      .returning();
    await auditar(tx, autorId, 'animais', id, 'NASCIMENTO_DESFEITO', motivo, {
      antes,
      depois,
      pais: await conferirFamilia(tx, depois),
    });
  }
  private async ler(tx: Transacao, id: string) {
    const [ficha] = await tx.select().from(animais).where(eq(animais.id, id)).for('update');
    if (!ficha) throw falha(400, 'CRIA_AUSENTE', 'Escolha crias já cadastradas.', 'criaIds');
    return ficha;
  }
}
