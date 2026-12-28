import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parse } from 'cookie';
import type { Request } from 'express';
import { hash, argon2id } from 'argon2';
export const aleatorio = () => randomBytes(32).toString('base64url');
export const resumo = (valor: string) => createHash('sha256').update(valor).digest('hex');
export const csrf = (token: string) => createHmac('sha256', token).update('csrf:v1').digest('base64url');
export const senhaHash = (senha: string) =>
  hash(senha, { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
export function lerCookie(req: Request, nome: string): string | undefined {
  const valor = parse(req.headers.cookie || '')[nome];
  return valor && /^[A-Za-z0-9_-]{43}$/.test(valor) ? valor : undefined;
}
export function coincide(a: string | undefined, b: string | undefined) {
  if (!a || !b || a.length !== 43 || b.length !== 43) return false;
  const primeiro = Buffer.from(a),
    segundo = Buffer.from(b);
  return primeiro.length === segundo.length && timingSafeEqual(primeiro, segundo);
}
