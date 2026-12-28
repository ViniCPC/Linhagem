import { criarApp } from './app';
async function iniciar() {
  const app = await criarApp();
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 3000), '127.0.0.1');
}
iniciar().catch(() => {
  console.error('Não foi possível iniciar a API. Confira a configuração e a porta.');
  process.exitCode = 1;
});
