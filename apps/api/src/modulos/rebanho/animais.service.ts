import { Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray, isNull, or } from 'drizzle-orm';
import { Banco, contem, violou, type Transacao } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { dataNaFazenda } from '../../plataforma/tempo';
import { animais, auditoria } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { Pagina } from '../identidade/dto';
import { AlterarAnimal, ArquivarAnimal, Busca, CriarAnimal, Filiacao, ReativarAnimal } from './dto';
import { lerHistorico } from './historico';
import { comPendencia, conferirLancamentos, emLactacao } from './lancamentos';
import { conferirFamilia, conferirPais, travarGenealogia } from './genealogia';
type Animal = typeof animais.$inferSelect;
const ausente = () => falha(404, 'ANIMAL_AUSENTE', 'Animal não encontrado.');
const duplicado = () =>
  falha(409, 'BRINCO_EM_USO', 'Já existe um animal com este brinco, ativo ou arquivado.', 'brinco');
export const nascimentoFuturo = (nascimento?: string | null) =>
  !!nascimento && nascimento > dataNaFazenda();
const recusarFuturo = (nascimento?: string | null) => {
  if (nascimentoFuturo(nascimento))
    throw falha(400, 'DATA_FUTURA', 'O nascimento não pode estar no futuro.', 'nascimento');
};
/** Trecho do brinco ou do nome. */
export const buscaAnimal = (texto: string) =>
  texto ? or(contem(animais.brinco, texto), contem(animais.nome, texto)) : undefined;
/** Condição da busca. A lista e o relatório do rebanho usam a mesma. */
export function filtroAnimais(q: Busca) {
  const lactacao = q.lactacao && (q.lactacao === 'PENDENTE' ? comPendencia : emLactacao());
  return and(
    q.origem === 'TODAS' ? undefined : eq(animais.origem, q.origem as Animal['origem']),
    lactacao || undefined,
    q.situacao === 'todos' ? undefined : eq(animais.arquivado, q.situacao === 'arquivados'),
    buscaAnimal(q.busca),
    q.sexo === 'DESCONHECIDO' ? isNull(animais.sexo) : q.sexo ? eq(animais.sexo, q.sexo) : undefined,
  );
}
/**
 * Definição dos indicadores de lactação. O painel e o resumo do rebanho partem daqui.
 * "Em lactação" conta fêmeas. Fichas sem sexo informado aparecem à parte, para revisão.
 */
export const indicadoresLactacao = {
  documentadas: { situacao: 'ativos', lactacao: 'DOCUMENTADA', sexo: 'F' },
  semSexo: { situacao: 'ativos', lactacao: 'DOCUMENTADA', sexo: 'DESCONHECIDO' },
  pendentes: { situacao: 'ativos', lactacao: 'PENDENTE' },
} as const satisfies Record<string, Partial<Busca>>;
@Injectable()
export class AnimaisService {
  constructor(private readonly banco: Banco) {}
  listar(q: Busca) {
    const filtro = filtroAnimais(q);
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select()
          .from(animais)
          .where(filtro)
          .orderBy(asc(q.ordenar === 'nome' ? animais.nome : animais.brinco), animais.id)
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(animais).where(filtro);
        return { itens, total, pagina: q.pagina, limite: q.limite };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  /** Conta animais ativos. As pendências ficam separadas dos períodos documentados. */
  resumoLactacao() {
    return this.banco.db.transaction(
      async (tx) => {
        const contar = async (filtros: Partial<Busca>) => {
          const filtro = filtroAnimais(Object.assign(new Busca(), filtros));
          const [{ total }] = await tx.select({ total: count() }).from(animais).where(filtro);
          return total;
        };
        return {
          documentadas: await contar(indicadoresLactacao.documentadas),
          semSexo: await contar(indicadoresLactacao.semSexo),
          pendentes: await contar(indicadoresLactacao.pendentes),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async ficha(id: string) {
    const [animal] = await this.banco.db.select().from(animais).where(eq(animais.id, id));
    if (!animal) throw ausente();
    return animal;
  }
  async historico(id: string, q: Pagina) {
    await this.ficha(id);
    return this.banco.db.transaction(
      async (tx) => ({
        ...(await lerHistorico(tx, id, q.limite, (q.pagina - 1) * q.limite)),
        pagina: q.pagina,
        limite: q.limite,
      }),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async criar(dto: CriarAnimal, req: Pedido) {
    recusarFuturo(dto.nascimento);
    return this.banco.db.transaction(async (tx) => {
      await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
      const [novo] = await this.inserir(tx, [{ dto }], req.ator.id, 'Ficha criada');
      if (!novo) throw duplicado();
      return novo;
    });
  }
  /** Identidade de um animal de fora. Não entra no efetivo da fazenda. */
  async criarExterno(
    tx: Transacao,
    dados: Pick<typeof animais.$inferInsert, 'nome' | 'sexo' | 'raca' | 'nascimento'>,
    autorId: string,
  ) {
    recusarFuturo(dados.nascimento);
    const [novo] = await tx
      .insert(animais)
      .values({ ...dados, origem: 'EXTERNO' })
      .returning();
    await auditar(tx, autorId, 'animais', novo.id, 'CADASTRO', 'Animal externo cadastrado', {
      depois: novo,
    });
    return novo;
  }
  async brincosEmUso(tx: Transacao, brincos: string[]) {
    if (!brincos.length) return new Set<string | null>();
    const usados = await tx
      .select({ brinco: animais.brinco })
      .from(animais)
      .where(and(eq(animais.origem, 'REBANHO'), inArray(animais.brinco, brincos)));
    return new Set(usados.map((a) => a.brinco));
  }
  /** Cria fichas com auditoria. Brincos em uso são omitidos do retorno e cabe a quem chama recusar. */
  async inserir(
    tx: Transacao,
    fichas: { dto: CriarAnimal; detalhes?: Record<string, unknown> }[],
    autorId: string,
    motivo: string,
  ) {
    // A mesma ordem em todas as cargas evita impasse entre transações simultâneas.
    const ordenadas = [...fichas].sort((a, b) => (a.dto.brinco < b.dto.brinco ? -1 : 1));
    const novos = await tx
      .insert(animais)
      .values(ordenadas.map((f) => f.dto))
      .onConflictDoNothing()
      .returning();
    const detalhes = new Map(fichas.map((f) => [f.dto.brinco, f.detalhes]));
    if (novos.length)
      await tx.insert(auditoria).values(
        novos.map((novo) => ({
          autorId,
          entidade: 'animais',
          entidadeId: novo.id,
          acao: 'CADASTRO',
          motivo,
          detalhes: { depois: novo, ...detalhes.get(novo.brinco!) },
        })),
      );
    return novos;
  }
  /**
   * Trava a ficha e confere se ela aceita um registro na data. A trava ordena os lançamentos
   * do animal e as correções de sexo e nascimento.
   */
  async conferirRegistro(
    tx: Transacao,
    id: string,
    data: string | null,
    { femea = false, novo = true }: { femea?: boolean; novo?: boolean } = {},
  ) {
    const [animal] = await tx.select().from(animais).where(eq(animais.id, id)).for('no key update');
    if (!animal) throw ausente();
    if (animal.origem !== 'REBANHO')
      throw falha(409, 'ANIMAL_EXTERNO', 'Somente animais do rebanho recebem registros.');
    if (novo && animal.arquivado)
      throw falha(409, 'FICHA_ARQUIVADA', 'Reative a ficha antes de incluir registros.');
    if (femea && animal.sexo === 'M')
      throw falha(409, 'ANIMAL_MACHO', 'A ficha registra um macho. Confira o animal.');
    if (data && data > dataNaFazenda())
      throw falha(400, 'DATA_FUTURA', 'A data não pode estar no futuro.', 'data');
    if (data && animal.nascimento && data < animal.nascimento)
      throw falha(400, 'DATA_ANTES_NASCIMENTO', 'A data é anterior ao nascimento do animal.', 'data');
    return animal;
  }
  filiar(id: string, dto: Filiacao, req: Pedido) {
    const { paiId, maeId, fonte } = dto;
    const conhecida = paiId !== null || maeId !== null;
    return this.gravar(
      id,
      dto.versao,
      fonte,
      req,
      'FILIACAO',
      async (_atual, tx) => {
        await conferirPais(tx, id, { paiId, maeId });
        return {
          paiId,
          maeId,
          filiacaoFonte: conhecida ? fonte : null,
          filiacaoEm: conhecida ? new Date() : null,
        };
      },
      true,
    );
  }
  /** Pais e avós para exibição. Nulo indica vínculo desconhecido. */
  ancestrais(id: string) {
    return this.banco.db.transaction(
      async (tx) => {
        const [animal] = await tx.select().from(animais).where(eq(animais.id, id));
        if (!animal) throw ausente();
        const buscar = async (ids: (string | null)[]) => {
          const validos = ids.filter((i): i is string => i !== null);
          const achados = validos.length
            ? await tx.select().from(animais).where(inArray(animais.id, validos))
            : [];
          return new Map(achados.map((a) => [a.id, a]));
        };
        const pais = await buscar([animal.paiId, animal.maeId]);
        const avos = await buscar([...pais.values()].flatMap((p) => [p.paiId, p.maeId]));
        const resumir = (a?: Animal) =>
          a
            ? {
                id: a.id,
                brinco: a.brinco,
                nome: a.nome,
                sexo: a.sexo,
                nascimento: a.nascimento,
                origem: a.origem,
                arquivado: a.arquivado,
              }
            : null;
        const ramo = (paiOuMae: string | null) => {
          const a = paiOuMae ? pais.get(paiOuMae) : undefined;
          return a
            ? {
                ...resumir(a)!,
                pai: resumir(avos.get(a.paiId ?? '')),
                mae: resumir(avos.get(a.maeId ?? '')),
              }
            : null;
        };
        return {
          id,
          fonte: animal.filiacaoFonte,
          registradaEm: animal.filiacaoEm,
          pai: ramo(animal.paiId),
          mae: ramo(animal.maeId),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async alterar(id: string, dto: AlterarAnimal, req: Pedido) {
    const { versao, motivo, ...campos } = dto;
    if (Object.values(campos).every((v) => v === undefined))
      throw falha(400, 'ALTERACAO_VAZIA', 'Informe ao menos um campo para corrigir.');
    recusarFuturo(campos.nascimento);
    try {
      // Sexo e nascimento podem contradizer a filiação já registrada.
      const familia = campos.sexo !== undefined || campos.nascimento !== undefined;
      return await this.gravar(
        id,
        versao,
        motivo,
        req,
        'CORRECAO',
        (atual) => {
          if (atual.origem === 'EXTERNO' && campos.nome === null)
            throw falha(400, 'NOME_OBRIGATORIO', 'Informe o nome do animal externo.', 'nome');
          return campos;
        },
        familia,
      );
    } catch (erro) {
      if (violou(erro, 'animais_brinco_local_idx')) throw duplicado();
      throw erro;
    }
  }
  arquivar(id: string, dto: ArquivarAnimal, req: Pedido) {
    return this.gravar(id, dto.versao, dto.motivo, req, 'ARQUIVAMENTO', (atual) => {
      if (atual.origem === 'EXTERNO')
        throw falha(409, 'ANIMAL_EXTERNO', 'Animais externos não fazem parte do efetivo a arquivar.');
      if (atual.arquivado) throw falha(409, 'JA_ARQUIVADO', 'Esta ficha já está arquivada.');
      return { arquivado: true };
    });
  }
  reativar(id: string, dto: ReativarAnimal, req: Pedido) {
    return this.gravar(id, dto.versao, dto.motivo, req, 'REATIVACAO', (atual) => {
      if (!atual.arquivado) throw falha(409, 'JA_ATIVO', 'Esta ficha já está ativa.');
      if (atual.brinco !== dto.brinco)
        throw falha(409, 'BRINCO_DIVERGENTE', 'O brinco conferido é diferente do registrado.', 'brinco');
      return { arquivado: false };
    });
  }
  /** Altera a ficha na versão lida e registra os valores anteriores na mesma transação. */
  private gravar(
    id: string,
    versao: number,
    motivo: string,
    req: Pedido,
    acao: 'CORRECAO' | 'ARQUIVAMENTO' | 'REATIVACAO' | 'FILIACAO',
    mudar: (atual: Animal, tx: Transacao) => Partial<Animal> | Promise<Partial<Animal>>,
    familia = false,
  ) {
    return this.banco.db.transaction(async (tx) => {
      if (familia) await travarGenealogia(tx);
      await confirmarEscrita(tx, req, ['ADMIN']);
      const [anterior] = await tx.select().from(animais).where(eq(animais.id, id)).for('update');
      if (!anterior) throw ausente();
      if (anterior.versao !== versao)
        throw falha(
          409,
          'VERSAO_DESATUALIZADA',
          'Outra pessoa alterou esta ficha. Recarregue para conferir os dados atuais.',
        );
      const [novo] = await tx
        .update(animais)
        .set({ ...(await mudar(anterior, tx)), versao: versao + 1 })
        .where(and(eq(animais.id, id), eq(animais.versao, versao)))
        .returning();
      const pais = familia ? await conferirFamilia(tx, novo) : undefined;
      if (familia) await conferirLancamentos(tx, novo);
      await auditar(tx, req.ator.id, 'animais', id, acao, motivo, {
        antes: anterior,
        depois: novo,
        ...(acao === 'FILIACAO' ? { pais } : {}),
      });
      return novo;
    });
  }
}
