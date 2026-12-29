import { Injectable } from '@nestjs/common';
import { count, eq, or, sql } from 'drizzle-orm';
import { Banco } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { animais, fornecedores, touros } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { AnimaisService } from '../rebanho/animais.service';
import { Consulta, NovoFornecedor, NovoTouro } from './dto';

const leitura = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

@Injectable()
export class CatalogoService {
  constructor(
    private readonly banco: Banco,
    private readonly animais: AnimaisService,
  ) {}
  fornecedores(q: Consulta) {
    const onde = q.busca
      ? sql`strpos(lower(${fornecedores.nome}), ${q.busca.toLowerCase()}) > 0`
      : undefined;
    return this.banco.db.transaction(async (tx) => {
      const itens = await tx
        .select()
        .from(fornecedores)
        .where(onde)
        .orderBy(sql`lower(${fornecedores.nome})`, fornecedores.id)
        .limit(q.limite)
        .offset((q.pagina - 1) * q.limite);
      const [{ total }] = await tx.select({ total: count() }).from(fornecedores).where(onde);
      return { itens, total, pagina: q.pagina, limite: q.limite };
    }, leitura);
  }
  criarFornecedor(dto: NovoFornecedor, req: Pedido) {
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      const [novo] = await tx.insert(fornecedores).values(dto).onConflictDoNothing().returning();
      if (!novo)
        throw falha(
          409,
          'FORNECEDOR_EXISTENTE',
          'Já existe um fornecedor com este nome ou documento.',
          'nome',
        );
      await auditar(tx, req.ator.id, 'fornecedores', novo.id, 'CADASTRO', 'Fornecedor cadastrado', {
        depois: novo,
      });
      return novo;
    });
  }
  touros(q: Consulta) {
    const texto = q.busca.toLowerCase();
    const onde = q.busca
      ? or(
          sql`strpos(lower(${animais.nome}), ${texto}) > 0`,
          sql`strpos(lower(${animais.brinco}), ${texto}) > 0`,
          sql`strpos(lower(${touros.codigo}), ${texto}) > 0`,
          sql`strpos(lower(${touros.central}), ${texto}) > 0`,
        )
      : undefined;
    return this.banco.db.transaction(async (tx) => {
      const itens = await tx
        .select({
          id: touros.id,
          animalId: touros.animalId,
          nome: animais.nome,
          brinco: animais.brinco,
          origem: animais.origem,
          central: touros.central,
          codigo: touros.codigo,
          lotes: sql<number>`(select count(*)::int from lotes l where l.touro_id = ${touros.id})`,
          saldo: sql<number>`(select coalesce(sum(l.saldo), 0)::int from lotes l where l.touro_id = ${touros.id})`,
        })
        .from(touros)
        .innerJoin(animais, eq(touros.animalId, animais.id))
        .where(onde)
        .orderBy(animais.nome, touros.id)
        .limit(q.limite)
        .offset((q.pagina - 1) * q.limite);
      const [{ total }] = await tx
        .select({ total: count() })
        .from(touros)
        .innerJoin(animais, eq(touros.animalId, animais.id))
        .where(onde);
      return { itens, total, pagina: q.pagina, limite: q.limite };
    }, leitura);
  }
  criarTouro(dto: NovoTouro, req: Pedido) {
    const { animalId, nome, raca, nascimento, central, codigo } = dto;
    if (animalId ? nome || raca || nascimento : !nome)
      throw falha(
        400,
        'IDENTIDADE_DO_TOURO',
        'Escolha um animal cadastrado ou informe o nome de um touro externo.',
        animalId ? 'animalId' : 'nome',
      );
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      let id = animalId;
      if (id) {
        // A trava ordena este vínculo com uma correção de sexo na ficha.
        const [animal] = await tx
          .select({ sexo: animais.sexo })
          .from(animais)
          .where(eq(animais.id, id))
          .for('no key update');
        if (!animal) throw falha(400, 'ANIMAL_AUSENTE', 'Escolha um animal já cadastrado.', 'animalId');
        if (animal.sexo !== 'M')
          throw falha(
            409,
            'SEXO_DO_TOURO',
            'A ficha escolhida não está registrada como macho. Corrija a ficha antes.',
            'animalId',
          );
        const [existente] = await tx
          .select({ id: touros.id })
          .from(touros)
          .where(eq(touros.animalId, id));
        if (existente)
          throw falha(409, 'TOURO_EXISTENTE', 'Este animal já está no catálogo.', 'animalId');
      } else
        id = (
          await this.animais.criarExterno(
            tx,
            { nome, sexo: 'M', raca: raca ?? null, nascimento: nascimento ?? null },
            req.ator.id,
          )
        ).id;
      const [novo] = await tx
        .insert(touros)
        .values({ animalId: id, central, codigo })
        .onConflictDoNothing()
        .returning();
      if (!novo)
        throw falha(409, 'CODIGO_EM_USO', 'Já existe um touro com este código na central.', 'codigo');
      await auditar(tx, req.ator.id, 'touros', novo.id, 'CADASTRO', 'Perfil comercial cadastrado', {
        depois: novo,
      });
      return novo;
    });
  }
}
