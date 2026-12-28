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
  (t) => [index('auditoria_entidade_idx').on(t.entidade, t.entidadeId, t.instante)],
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
