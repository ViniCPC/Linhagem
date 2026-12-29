// Prepara em .local/versao-anterior a API da última versão publicada, para o ensaio de retorno.
// A referência é a etiqueta v* mais recente antes deste commit. VERSAO_ANTERIOR indica outra.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' }).trim();
function procurar() {
  if (process.env.VERSAO_ANTERIOR) return process.env.VERSAO_ANTERIOR;
  try {
    return git('describe', '--tags', '--abbrev=0', '--match', 'v*', 'HEAD^');
  } catch {
    console.error('Nenhuma etiqueta v* antes deste commit. Crie a etiqueta ou defina VERSAO_ANTERIOR.');
    process.exit(1);
  }
}
const referencia = procurar();
const commit = git('rev-parse', '--verify', `${referencia}^{commit}`);
const pasta = resolve('.local/versao-anterior');
const marca = resolve(pasta, 'versao.json');
const pronta = existsSync(marca) && JSON.parse(readFileSync(marca, 'utf8')).commit === commit;
if (!pronta) {
  await rm(pasta, { recursive: true, force: true });
  await mkdir(pasta, { recursive: true });
  const partes = ['apps/api/src', 'apps/api/drizzle', 'apps/api/tsconfig.json'];
  git(
    'archive',
    '--format=tar',
    `--output=${resolve(pasta, 'api.tar')}`,
    commit,
    ...partes,
    'tsconfig.json',
  );
  // Nomes relativos. O tar do Git no Windows trata "C:" como outro computador.
  execFileSync('tar', ['-xf', 'api.tar'], { cwd: pasta, stdio: 'inherit' });
  // As dependências são as da versão atual, na pasta do projeto.
  const tsc = resolve('node_modules/typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', resolve(pasta, 'apps/api/tsconfig.json')], {
    stdio: 'inherit',
  });
  writeFileSync(marca, JSON.stringify({ referencia, commit }));
}
console.log(`Versão anterior: ${referencia}, commit ${commit.slice(0, 7)}.`);
