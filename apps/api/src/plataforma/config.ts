import 'dotenv/config';
import { resolve } from 'node:path';

export function databaseUrl(teste = false): string {
  const direta = process.env[teste ? 'TEST_DATABASE_URL' : 'DATABASE_URL'];
  if (direta) return direta;
  const senha = process.env.POSTGRES_PASSWORD;
  if (!senha) throw new Error('Configure POSTGRES_PASSWORD ou a URL do banco no .env.');
  const porta = teste ? process.env.POSTGRES_TEST_PORT || '55433' : process.env.POSTGRES_PORT || '55432';
  return `postgresql://rebanho:${encodeURIComponent(senha)}@127.0.0.1:${porta}/${teste ? 'rebanho_test' : 'rebanho'}`;
}

export const producao = process.env.NODE_ENV === 'production';
/** Pasta dos anexos. Fica fora de tudo o que o servidor web publica. */
export function pastaArquivos(): string {
  const pasta = process.env.ARQUIVOS_DIR;
  if (!pasta && producao) throw new Error('Configure ARQUIVOS_DIR em produção.');
  return resolve(pasta || '.local/arquivos');
}
export const origem = new URL(process.env.APP_ORIGIN || 'http://localhost:4200').origin;
if (producao && !origem.startsWith('https://'))
  throw new Error('APP_ORIGIN deve usar HTTPS em produção.');
export const cookieSessao = producao ? '__Host-rebanho' : 'rebanho_sid';
export const cookieEntrada = producao ? '__Host-entrada' : 'rebanho_entrada';
export const opcoesCookie = { httpOnly: true, secure: producao, sameSite: 'lax' as const, path: '/' };
