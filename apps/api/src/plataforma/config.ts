import 'dotenv/config';

export function databaseUrl(teste = false): string {
  const direta = process.env[teste ? 'TEST_DATABASE_URL' : 'DATABASE_URL'];
  if (direta) return direta;
  const senha = process.env.POSTGRES_PASSWORD;
  if (!senha) throw new Error('Configure POSTGRES_PASSWORD ou a URL do banco no .env.');
  const porta = teste ? process.env.POSTGRES_TEST_PORT || '55433' : process.env.POSTGRES_PORT || '55432';
  return `postgresql://rebanho:${encodeURIComponent(senha)}@127.0.0.1:${porta}/${teste ? 'rebanho_test' : 'rebanho'}`;
}

export const producao = process.env.NODE_ENV === 'production';
export const origem = new URL(process.env.APP_ORIGIN || 'http://localhost:4200').origin;
if (producao && !origem.startsWith('https://'))
  throw new Error('APP_ORIGIN deve usar HTTPS em produção.');
export const cookieSessao = producao ? '__Host-rebanho' : 'rebanho_sid';
export const cookieEntrada = producao ? '__Host-entrada' : 'rebanho_entrada';
export const opcoesCookie = { httpOnly: true, secure: producao, sameSite: 'lax' as const, path: '/' };
