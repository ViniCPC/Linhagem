import { sql } from 'drizzle-orm';
import type { LinhaPrevia } from '../modulos/importacao/importacoes.service';
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  index,
  uniqueIndex,
  date,
  jsonb,
  check,
  numeric,
  bigserial,
  primaryKey,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const perfis = ['ADMIN', 'OPERADOR', 'CONSULTA'] as const;
export type Perfil = (typeof perfis)[number];
export const perfil = pgEnum('perfil', perfis);
const instante = (nome: string) => timestamp(nome, { withTimezone: true });
export const usuarios = pgTable('usuarios', {
  id: uuid().primaryKey().defaultRandom(),
  nome: varchar({ length: 120 }).notNull(),
  email: varchar({ length: 254 }).notNull().unique(),
  senhaHash: text('senha_hash').notNull(),
  perfil: perfil().notNull(),
  ativo: boolean().notNull().default(true),
  versao: integer().notNull().default(1),
  criadoEm: instante('criado_em').notNull().defaultNow(),
});
export const sessoes = pgTable(
  'sessoes',
  {
    resumo: varchar({ length: 64 }).primaryKey(),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    ultimaAtividade: instante('ultima_atividade').notNull().defaultNow(),
    expiraEm: instante('expira_em').notNull(),
  },
  (t) => [index('sessoes_usuario_idx').on(t.usuarioId), index('sessoes_expiracao_idx').on(t.expiraEm)],
);
export const auditoria = pgTable(
  'auditoria',
  {
    id: uuid().primaryKey().defaultRandom(),
    autorId: uuid('autor_id').references(() => usuarios.id),
    instante: instante('instante').notNull().defaultNow(),
    entidade: varchar({ length: 30 }).notNull(),
    entidadeId: uuid('entidade_id').notNull(),
    acao: varchar({ length: 60 }).notNull(),
    motivo: varchar({ length: 300 }).notNull(),
    detalhes: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [
    index('auditoria_entidade_idx').on(t.entidade, t.entidadeId, t.instante),
    index('auditoria_instante_idx').on(t.instante, t.id),
  ],
);
export const tentativas = pgTable(
  'tentativas_login',
  {
    chave: text().primaryKey(),
    quantidade: integer().notNull(),
    expiraEm: instante('expira_em').notNull(),
  },
  (t) => [index('tentativas_expiracao_idx').on(t.expiraEm)],
);
export const origens = ['REBANHO', 'EXTERNO'] as const;
export const origem = pgEnum('origem_animal', origens);
export const sexos = ['F', 'M'] as const;
export type Sexo = (typeof sexos)[number];
export const sexo = pgEnum('sexo_animal', sexos);
export const racas = ['HOLANDESA'] as const;
export const animais = pgTable(
  'animais',
  {
    id: uuid().primaryKey().defaultRandom(),
    origem: origem().notNull().default('REBANHO'),
    // Animais externos podem não ter brinco nesta fazenda.
    brinco: varchar({ length: 40 }),
    nome: varchar({ length: 120 }),
    sexo: sexo(),
    raca: varchar({ length: 40 }),
    nascimento: date(),
    arquivado: boolean().notNull().default(false),
    // Filiação declarada. Um vínculo nulo é desconhecido.
    paiId: uuid('pai_id').references((): AnyPgColumn => animais.id),
    maeId: uuid('mae_id').references((): AnyPgColumn => animais.id),
    filiacaoFonte: varchar('filiacao_fonte', { length: 200 }),
    filiacaoEm: instante('filiacao_em'),
    versao: integer().notNull().default(1),
  },
  (t) => [
    uniqueIndex('animais_brinco_local_idx')
      .on(t.brinco)
      .where(sql`${t.origem} = 'REBANHO'`),
    check('animais_brinco_local', sql`${t.origem} <> 'REBANHO' or ${t.brinco} is not null`),
    index('animais_pai_idx').on(t.paiId),
    index('animais_mae_idx').on(t.maeId),
    check(
      'animais_pais_distintos',
      sql`${t.paiId} <> ${t.id} and ${t.maeId} <> ${t.id} and ${t.paiId} <> ${t.maeId}`,
    ),
    check(
      'animais_filiacao_fonte',
      sql`(${t.paiId} is null and ${t.maeId} is null) = (${t.filiacaoFonte} is null) and (${t.filiacaoFonte} is null) = (${t.filiacaoEm} is null)`,
    ),
    check('animais_brinco_canonico', sql`${t.brinco} <> '' and ${t.brinco} = upper(trim(${t.brinco}))`),
  ],
);
export const importacoes = pgTable(
  'importacoes',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    arquivo: varchar({ length: 120 }).notNull(),
    resumo: varchar({ length: 64 }).notNull(),
    linhas: jsonb().$type<LinhaPrevia[]>().notNull(),
    criadaEm: instante('criada_em').notNull().defaultNow(),
    expiraEm: instante('expira_em').notNull(),
    confirmadaEm: instante('confirmada_em'),
  },
  (t) => [index('importacoes_expiracao_idx').on(t.expiraEm)],
);
/** Intervalo [inicio, fim). O fim é o primeiro dia fora do período. */
export const lactacoes = pgTable(
  'lactacoes',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id')
      .notNull()
      .references(() => animais.id),
    inicio: date().notNull(),
    fim: date(),
    versao: integer().notNull().default(1),
  },
  (t) => [
    index('lactacoes_animal_idx').on(t.animalId, t.inicio),
    check('lactacoes_intervalo', sql`${t.fim} > ${t.inicio}`),
    // A migração acrescenta lactacoes_sem_sobreposicao, que o Drizzle não descreve.
  ],
);
/** Notícia de lactação atual sem início conhecido, à espera de conferência. */
export const lactacoesPendentes = pgTable(
  'lactacoes_pendentes',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id')
      .notNull()
      .references(() => animais.id),
    informadaEm: date('informada_em').notNull(),
    fonte: varchar({ length: 200 }).notNull(),
    resolvidaEm: instante('resolvida_em'),
  },
  (t) => [
    uniqueIndex('lactacoes_pendentes_animal_idx')
      .on(t.animalId)
      .where(sql`${t.resolvidaEm} is null`),
  ],
);
export const producoes = pgTable(
  'producoes',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id')
      .notNull()
      .references(() => animais.id),
    data: date().notNull(),
    litros: numeric({ precision: 5, scale: 2 }).notNull(),
    origem: varchar({ length: 120 }).notNull(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    versao: integer().notNull().default(1),
  },
  (t) => [
    uniqueIndex('producoes_animal_dia_idx').on(t.animalId, t.data),
    check('producoes_litros', sql`${t.litros} >= 0`),
  ],
);
/** Total coletivo do dia. Não se relaciona com animais. */
export const coletasTanque = pgTable(
  'coletas_tanque',
  {
    id: uuid().primaryKey().defaultRandom(),
    data: date().notNull(),
    litros: numeric({ precision: 8, scale: 2 }).notNull(),
    origem: varchar({ length: 120 }).notNull(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    versao: integer().notNull().default(1),
  },
  (t) => [
    uniqueIndex('coletas_tanque_dia_idx').on(t.data),
    check('coletas_tanque_litros', sql`${t.litros} >= 0`),
  ],
);
export const tiposOcorrencia = ['OBSERVACAO', 'DIAGNOSTICO'] as const;
export type TipoOcorrencia = (typeof tiposOcorrencia)[number];
export const tipoOcorrencia = pgEnum('tipo_ocorrencia', tiposOcorrencia);
export const ocorrencias = pgTable(
  'ocorrencias',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id')
      .notNull()
      .references(() => animais.id),
    data: date().notNull(),
    tipo: tipoOcorrencia().notNull(),
    descricao: varchar({ length: 2000 }).notNull(),
    categoria: varchar({ length: 60 }),
    responsavel: varchar({ length: 120 }).notNull(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    versao: integer().notNull().default(1),
  },
  (t) => [index('ocorrencias_animal_idx').on(t.animalId, t.data)],
);
/** Recibo de cada intenção de escrita. Repetir a chave devolve a mesma resposta. */
export const chavesIdempotencia = pgTable(
  'chaves_idempotencia',
  {
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    chave: uuid().notNull(),
    resumo: varchar({ length: 64 }).notNull(),
    resposta: jsonb(),
    criadaEm: instante('criada_em').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.chave] })],
);
export const fornecedores = pgTable(
  'fornecedores',
  {
    id: uuid().primaryKey().defaultRandom(),
    nome: varchar({ length: 120 }).notNull(),
    documento: varchar({ length: 14 }).unique(),
    contato: varchar({ length: 120 }),
  },
  (t) => [uniqueIndex('fornecedores_nome_idx').on(sql`lower(${t.nome})`)],
);
/** Perfil comercial. A identidade do touro continua em animais. */
export const touros = pgTable(
  'touros',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id')
      .notNull()
      .unique()
      .references(() => animais.id),
    central: varchar({ length: 80 }).notNull(),
    codigo: varchar({ length: 40 }).notNull(),
  },
  (t) => [uniqueIndex('touros_codigo_idx').on(sql`lower(${t.central})`, t.codigo)],
);
/** Zero informado e doação são custos conhecidos. Desconhecido não tem valor. */
export const situacoesCusto = ['DESCONHECIDO', 'INFORMADO', 'DOACAO'] as const;
export type SituacaoCusto = (typeof situacoesCusto)[number];
export const situacaoCusto = pgEnum('situacao_custo', situacoesCusto);
export const lotes = pgTable(
  'lotes',
  {
    id: uuid().primaryKey().defaultRandom(),
    touroId: uuid('touro_id')
      .notNull()
      .references(() => touros.id),
    fornecedorId: uuid('fornecedor_id')
      .notNull()
      .references(() => fornecedores.id),
    codigo: varchar({ length: 60 }).notNull(),
    localizacao: varchar({ length: 120 }).notNull(),
    custoSituacao: situacaoCusto('custo_situacao').notNull(),
    custoCentavos: integer('custo_centavos'),
    ativo: boolean().notNull().default(true),
    // Só o serviço de estoque altera o saldo, sempre junto de um movimento.
    saldo: integer().notNull().default(0),
    versao: integer().notNull().default(1),
  },
  (t) => [
    uniqueIndex('lotes_codigo_idx').on(t.fornecedorId, t.touroId, t.codigo),
    index('lotes_touro_idx').on(t.touroId),
    check('lotes_saldo', sql`${t.saldo} >= 0`),
    check(
      'lotes_custo',
      sql`(${t.custoSituacao} = 'DESCONHECIDO') = (${t.custoCentavos} is null) and (${t.custoSituacao} <> 'DOACAO' or ${t.custoCentavos} = 0) and ${t.custoCentavos} >= 0`,
    ),
  ],
);
export const tiposMovimento = ['ENTRADA', 'SAIDA', 'AJUSTE_ENTRADA', 'AJUSTE_SAIDA', 'ESTORNO'] as const;
export type TipoMovimento = (typeof tiposMovimento)[number];
export const tipoMovimento = pgEnum('tipo_movimento', tiposMovimento);
/** Extrato. Um movimento nunca é alterado. Correções entram como novos movimentos. */
export const movimentos = pgTable(
  'movimentos',
  {
    id: uuid().primaryKey().defaultRandom(),
    ordem: bigserial({ mode: 'number' }).notNull(),
    loteId: uuid('lote_id')
      .notNull()
      .references(() => lotes.id),
    tipo: tipoMovimento().notNull(),
    /** Quantidade com sinal. O sinal vem do tipo. */
    variacao: integer().notNull(),
    saldoApos: integer('saldo_apos').notNull(),
    motivo: varchar({ length: 300 }).notNull(),
    estornaId: uuid('estorna_id')
      .unique('movimentos_estorno_unico')
      .references((): AnyPgColumn => movimentos.id),
    /** Preenchido na baixa e na devolução de uma inseminação. */
    inseminacaoId: uuid('inseminacao_id').references((): AnyPgColumn => inseminacoes.id),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    criadoEm: instante('criado_em').notNull().defaultNow(),
  },
  (t) => [
    index('movimentos_lote_idx').on(t.loteId, t.ordem),
    // Uma inseminação tem no máximo uma baixa e uma devolução.
    uniqueIndex('movimentos_inseminacao_idx').on(t.inseminacaoId, t.tipo),
    check('movimentos_saldo', sql`${t.saldoApos} >= 0`),
    check('movimentos_estorno', sql`(${t.tipo} = 'ESTORNO') = (${t.estornaId} is not null)`),
    check(
      'movimentos_sinal',
      sql`${t.variacao} <> 0 and case when ${t.tipo} in ('ENTRADA', 'AJUSTE_ENTRADA') then ${t.variacao} > 0 when ${t.tipo} in ('SAIDA', 'AJUSTE_SAIDA') then ${t.variacao} < 0 else true end`,
    ),
  ],
);
/** ATUAL consome uma dose de um lote. HISTORICO guarda o que se sabe, sem mexer no estoque. */
export const origensInseminacao = ['ATUAL', 'HISTORICO'] as const;
export type OrigemInseminacao = (typeof origensInseminacao)[number];
export const origemInseminacao = pgEnum('origem_inseminacao', origensInseminacao);
export const inseminacoes = pgTable(
  'inseminacoes',
  {
    id: uuid().primaryKey().defaultRandom(),
    matrizId: uuid('matriz_id')
      .notNull()
      .references(() => animais.id),
    origem: origemInseminacao().notNull(),
    /** Nula apenas em registro histórico sem data conhecida. */
    data: date(),
    loteId: uuid('lote_id').references(() => lotes.id),
    touroId: uuid('touro_id').references(() => touros.id),
    /** Fonte do registro histórico. */
    referencia: varchar({ length: 200 }),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    criadaEm: instante('criada_em').notNull().defaultNow(),
    canceladaEm: instante('cancelada_em'),
    canceladaPor: uuid('cancelada_por').references(() => usuarios.id),
    cancelamentoMotivo: varchar('cancelamento_motivo', { length: 300 }),
    /** Decisão tomada no cancelamento. Nula quando o registro não consumiu dose. */
    doseUsada: boolean('dose_usada'),
  },
  (t) => [
    index('inseminacoes_matriz_idx').on(t.matrizId, t.data),
    check(
      'inseminacoes_origem',
      sql`case when ${t.origem} = 'ATUAL' then ${t.loteId} is not null and ${t.touroId} is not null and ${t.data} is not null and ${t.referencia} is null else ${t.loteId} is null and ${t.referencia} is not null end`,
    ),
    check(
      'inseminacoes_cancelamento',
      sql`(${t.canceladaEm} is null) = (${t.canceladaPor} is null) and (${t.canceladaEm} is null) = (${t.cancelamentoMotivo} is null) and (${t.doseUsada} is not null) = (${t.canceladaEm} is not null and ${t.origem} = 'ATUAL')`,
    ),
  ],
);
/** O que a equipe informou. O sistema não deduz o resultado. */
export const situacoesResultado = ['PRENHE', 'VAZIA', 'INCONCLUSIVO', 'OUTRO'] as const;
export type SituacaoResultado = (typeof situacoesResultado)[number];
export const situacaoResultado = pgEnum('situacao_resultado', situacoesResultado);
export const resultados = pgTable(
  'resultados_inseminacao',
  {
    id: uuid().primaryKey().defaultRandom(),
    inseminacaoId: uuid('inseminacao_id')
      .notNull()
      .references(() => inseminacoes.id),
    data: date().notNull(),
    retificaId: uuid('retifica_id')
      .references((): AnyPgColumn => resultados.id)
      .unique(),
    resultado: situacaoResultado().notNull(),
    observacao: varchar({ length: 1000 }),
    responsavel: varchar({ length: 120 }).notNull(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    criadoEm: instante('criado_em').notNull().defaultNow(),
  },
  (t) => [
    index('resultados_inseminacao_idx').on(t.inseminacaoId, t.data),
    check('resultados_outro', sql`${t.resultado} <> 'OUTRO' or ${t.observacao} is not null`),
  ],
);
export const partos = pgTable(
  'partos',
  {
    id: uuid().primaryKey().defaultRandom(),
    maeId: uuid('mae_id')
      .notNull()
      .references(() => animais.id),
    data: date().notNull(),
    inseminacaoId: uuid('inseminacao_id').references(() => inseminacoes.id),
    /** A equipe confirmou que o touro da inseminação é o pai das crias. */
    paiConfirmado: boolean('pai_confirmado').notNull(),
    observacao: varchar({ length: 1000 }),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    criadoEm: instante('criado_em').notNull().defaultNow(),
    canceladoEm: instante('cancelado_em'),
    canceladoPor: uuid('cancelado_por').references(() => usuarios.id),
    cancelamentoMotivo: varchar('cancelamento_motivo', { length: 300 }),
  },
  (t) => [
    uniqueIndex('partos_mae_dia_idx')
      .on(t.maeId, t.data)
      .where(sql`${t.canceladoEm} is null`),
    uniqueIndex('partos_inseminacao_idx')
      .on(t.inseminacaoId)
      .where(sql`${t.canceladoEm} is null`),
    check('partos_pai', sql`not ${t.paiConfirmado} or ${t.inseminacaoId} is not null`),
    check(
      'partos_cancelamento',
      sql`(${t.canceladoEm} is null) = (${t.canceladoPor} is null) and (${t.canceladoEm} is null) = (${t.cancelamentoMotivo} is null)`,
    ),
  ],
);
/** Parentesco da cria antes do parto, para desfazer o vínculo se o parto for cancelado. */
export type ParentescoAnterior = {
  paiId: string | null;
  maeId: string | null;
  nascimento: string | null;
  filiacaoFonte: string | null;
  filiacaoEm: string | null;
};
export const partosCrias = pgTable(
  'partos_crias',
  {
    partoId: uuid('parto_id')
      .notNull()
      .references(() => partos.id),
    animalId: uuid('animal_id')
      .notNull()
      .references(() => animais.id),
    anterior: jsonb().$type<ParentescoAnterior>().notNull(),
    /** Falso depois que o parto é cancelado. */
    vigente: boolean().notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.partoId, t.animalId] }),
    uniqueIndex('partos_crias_animal_idx')
      .on(t.animalId)
      .where(sql`${t.vigente}`),
  ],
);
export const tiposDocumento = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type TipoDocumento = (typeof tiposDocumento)[number];
/** O conteúdo fica na pasta privada, com a chave como nome. Aqui ficam os dados do arquivo. */
export const documentos = pgTable(
  'documentos',
  {
    id: uuid().primaryKey().defaultRandom(),
    animalId: uuid('animal_id').references(() => animais.id),
    loteId: uuid('lote_id').references(() => lotes.id),
    nome: varchar({ length: 200 }).notNull(),
    tipo: varchar({ length: 40, enum: tiposDocumento }).notNull(),
    tamanho: integer().notNull(),
    sha256: varchar({ length: 64 }).notNull(),
    chave: varchar({ length: 64 }).notNull().unique(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuarios.id),
    criadoEm: instante('criado_em').notNull().defaultNow(),
  },
  (t) => [
    // O mesmo conteúdo entra uma vez em cada ficha ou lote. Reenviar não duplica.
    uniqueIndex('documentos_animal_idx').on(t.animalId, t.sha256),
    uniqueIndex('documentos_lote_idx').on(t.loteId, t.sha256),
    check('documentos_vinculo', sql`(${t.animalId} is null) <> (${t.loteId} is null)`),
    check('documentos_tamanho', sql`${t.tamanho} > 0`),
  ],
);
