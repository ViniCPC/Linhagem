import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Banco } from '../plataforma/banco';
export async function migrar(banco: Banco) {
  await migrate(banco.db, { migrationsFolder: 'apps/api/drizzle' });
}
if (require.main === module) {
  const banco = new Banco();
  migrar(banco)
    .then(() => console.log('Migrações aplicadas.'))
    .catch(() => {
      console.error('Falha ao aplicar as migrações. Confira o banco configurado.');
      process.exitCode = 1;
    })
    .finally(() => banco.pool.end());
}
