import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { sql, type SQLWrapper } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { databaseUrl } from './config';

@Injectable()
export class Banco implements OnApplicationShutdown {
  readonly pool = new Pool({
    connectionString: databaseUrl(),
    max: 12,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
  });
  readonly db = drizzle(this.pool, { schema });
  constructor() {
    const avisar = () => console.error('Conexão interrompida com o banco.');
    this.pool.on('error', avisar);
    // Uma conexão em uso não avisa o pool. Sem este ouvinte, a queda encerraria a API.
    this.pool.on('connect', (conexao) => conexao.on('error', avisar));
  }
  onApplicationShutdown() {
    return this.pool.end();
  }
}
export type Transacao = Parameters<Parameters<Banco['db']['transaction']>[0]>[0];
@Global()
@Module({ providers: [Banco], exports: [Banco] })
export class BancoModule {}
/**
 * Busca um trecho sem distinguir maiúsculas. A ordenação explícita evita depender do idioma do
 * servidor, que em "C" não converte letras acentuadas.
 */
export const contem = (campo: SQLWrapper, texto: string) =>
  sql`strpos(upper(${campo} collate "pg_unicode_fast"), ${texto.toUpperCase()}) > 0`;
/** Indica se o erro do PostgreSQL veio de uma restrição conhecida. */
export const violou = (erro: unknown, restricao: string) =>
  erro instanceof Error && (erro.cause as { constraint?: string })?.constraint === restricao;
