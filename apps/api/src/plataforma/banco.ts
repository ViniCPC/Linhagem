import { Global, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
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
    this.pool.on('error', () => console.error('Conexão interrompida com o banco.'));
  }
  onApplicationShutdown() {
    return this.pool.end();
  }
}
export type Transacao = Parameters<Parameters<Banco['db']['transaction']>[0]>[0];
@Global()
@Module({ providers: [Banco], exports: [Banco] })
export class BancoModule {}
