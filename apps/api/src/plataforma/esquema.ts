import { readFileSync } from 'node:fs';
import type { Pool } from 'pg';

export const pastaMigracoes = 'apps/api/drizzle';
/** Compara as migrações desta versão com as que o banco já recebeu. */
export async function situacaoDoEsquema(pool: Pick<Pool, 'query'>) {
  const { entries } = JSON.parse(readFileSync(pastaMigracoes + '/meta/_journal.json', 'utf8')) as {
    entries: { when: number; tag: string }[];
  };
  const { rows: tabela } = await pool.query<{ existe: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as existe",
  );
  const { rows } = tabela[0].existe
    ? await pool.query<{ quando: string }>(
        'select created_at::text as quando from drizzle.__drizzle_migrations',
      )
    : { rows: [] };
  const aplicadas = new Set(rows.map((r) => Number(r.quando)));
  const conhecidas = entries.filter((e) => aplicadas.has(e.when));
  return {
    aplicadas: rows.length,
    ultima: conhecidas.at(-1)?.tag ?? null,
    pendentes: entries.filter((e) => !aplicadas.has(e.when)).map((e) => e.tag),
    /** Migrações de uma versão mais nova que esta. */
    desconhecidas: rows.length - conhecidas.length,
  };
}
// Nenhuma regra altera estas linhas. O papel da API nem recebe permissão para isso.
const imutaveis = ['auditoria', 'movimentos', 'documentos', 'resultados_inseminacao'];
const descartaveis = ['sessoes', 'tentativas_login', 'importacoes'];
/** Dá ao papel da API acesso às linhas, sem poder sobre a estrutura. Pode ser repetido. */
export async function concederAcesso(pool: Pick<Pool, 'query'>, papel: string) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(papel)) throw new Error('Nome de papel do banco inválido.');
  await pool.query(`
    grant usage on schema public, drizzle to ${papel};
    revoke all on all tables in schema public, drizzle from ${papel};
    grant select, insert, update on all tables in schema public to ${papel};
    revoke update on ${imutaveis.join(', ')} from ${papel};
    grant delete on ${descartaveis.join(', ')} to ${papel};
    grant usage on all sequences in schema public to ${papel};
    grant select on drizzle.__drizzle_migrations to ${papel};`);
}
