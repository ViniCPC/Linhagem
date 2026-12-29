import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { databaseUrl } from '../../src/plataforma/config';
import { Banco } from '../../src/plataforma/banco';
import { migrar } from '../../src/cli/migrar';

// Cada execução cria sua própria base. A URL de teste aponta para o servidor que a hospeda.
export async function prepararBase() {
  const inicial = process.env.DATABASE_URL;
  const destino = new URL(databaseUrl(true));
  const uso = new URL(databaseUrl());
  if (
    !destino.pathname.endsWith('_test') ||
    (destino.host === uso.host && destino.pathname === uso.pathname)
  )
    throw new Error('Configure uma base de testes separada, com sufixo _test.');
  const controle = new Client({ connectionString: destino.href });
  await controle.connect();
  const nome = 'rebanho_ci_' + randomUUID().replaceAll('-', '');
  try {
    await controle.query('create database ' + nome + ' template template0');
  } catch (e) {
    await controle.end();
    throw e;
  }
  destino.pathname = '/' + nome;
  process.env.DATABASE_URL = destino.href;
  const arquivos = await mkdtemp(join(tmpdir(), 'rebanho-arquivos-'));
  process.env.ARQUIVOS_DIR = arquivos;
  const banco = new Banco();
  async function fechar() {
    await banco.pool.end();
    if (inicial === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = inicial;
    delete process.env.ARQUIVOS_DIR;
    await rm(arquivos, { recursive: true, force: true });
    try {
      await controle.query('drop database ' + nome);
    } finally {
      await controle.end();
    }
  }
  try {
    await migrar(banco);
    return { banco, arquivos, fechar };
  } catch (e) {
    await fechar();
    throw e;
  }
}
