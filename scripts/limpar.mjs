// Apaga pastas geradas. O fs.rmSync do Node 24 não apaga nem avisa em caminhos com acento no Windows.
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';

const geradas = ['dist/api', 'dist/api/test', 'coverage'];
for (const pasta of process.argv.slice(2)) {
  if (!geradas.includes(pasta)) throw new Error(`${pasta} não é uma pasta gerada.`);
  await rm(pasta, { recursive: true, force: true, maxRetries: 3 });
  if (existsSync(pasta)) throw new Error(`Não foi possível apagar ${pasta}.`);
}
