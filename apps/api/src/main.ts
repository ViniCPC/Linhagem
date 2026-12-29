import { criarApp } from './app';
import { Banco } from './plataforma/banco';
import { versao } from './plataforma/config';
import { Aviso } from './plataforma/copias';
import { situacaoDoEsquema } from './plataforma/esquema';

async function iniciar() {
  const app = await criarApp();
  try {
    const { pendentes, desconhecidas } = await situacaoDoEsquema(app.get(Banco).pool);
    if (pendentes.length)
      throw new Aviso(`Faltam migrações neste banco: ${pendentes.join(', ')}. Execute db:migrate.`);
    // Só acontece ao voltar para uma versão anterior.
    if (desconhecidas)
      console.warn(
        `O banco recebeu ${desconhecidas} migração(ões) mais nova(s) que a versão ${versao}. ` +
          'Confira a tabela de compatibilidade antes de liberar o uso.',
      );
    app.enableShutdownHooks();
    await app.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1');
  } catch (erro) {
    await app.close();
    throw erro;
  }
  console.log(`Caderno Rural ${versao} em execução.`);
}
iniciar().catch((erro: unknown) => {
  console.error(
    erro instanceof Aviso
      ? erro.message
      : 'Não foi possível iniciar a API. Confira a configuração e a porta.',
  );
  process.exitCode = 1;
});
