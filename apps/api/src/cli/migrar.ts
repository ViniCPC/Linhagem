import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Banco } from '../plataforma/banco';
import { pastaCopias, producao } from '../plataforma/config';
import { Aviso, verificarUltima } from '../plataforma/copias';
import { concederAcesso, pastaMigracoes, situacaoDoEsquema } from '../plataforma/esquema';

/** Aplica o que falta, uma execução por vez. */
export async function migrar(banco: Banco, { copias, papel }: { copias?: string; papel?: string } = {}) {
  const trava = await banco.pool.connect();
  try {
    await trava.query("select pg_advisory_lock(hashtext('migracoes'))");
    const { aplicadas, pendentes } = await situacaoDoEsquema(banco.pool);
    // Um banco novo não tem o que copiar.
    if (copias && aplicadas && pendentes.length) {
      const { manifesto } = await verificarUltima(copias, 1).catch((erro: unknown) => {
        throw erro instanceof Aviso
          ? new Aviso(`Faça uma cópia antes de alterar a estrutura. ${erro.message}`)
          : erro;
      });
      if (manifesto.esquema.aplicadas !== aplicadas)
        throw new Aviso('A última cópia é de outra estrutura. Faça uma cópia deste banco.');
    }
    await migrate(banco.db, { migrationsFolder: pastaMigracoes });
    if (papel) await concederAcesso(banco.pool, papel);
    return pendentes;
  } finally {
    await trava.query("select pg_advisory_unlock(hashtext('migracoes'))").catch(() => {});
    trava.release();
  }
}
if (require.main === module) {
  const banco = new Banco();
  Promise.resolve()
    .then(() =>
      migrar(banco, {
        copias: producao ? pastaCopias() : undefined,
        papel: process.env.BANCO_APP_USUARIO,
      }),
    )
    .then((novas) =>
      console.log(novas.length ? `Migrações aplicadas: ${novas.join(', ')}.` : 'Nada a migrar.'),
    )
    .catch((erro: unknown) => {
      console.error(
        erro instanceof Aviso
          ? erro.message
          : 'Falha ao aplicar as migrações. Confira o banco configurado.',
      );
      process.exitCode = 1;
    })
    .finally(() => banco.pool.end());
}
