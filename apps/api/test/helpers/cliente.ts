import assert from 'node:assert/strict';
import { origem } from '../../src/plataforma/config';
export type Credencial = { cookie: string; csrf: string };
export function criarCliente(url: string, senha: string) {
  function requisitar(
    rota: string,
    method = 'GET',
    cred?: Credencial,
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    return fetch(url + rota, {
      method,
      headers: {
        'content-type': 'application/json',
        origin: origem,
        ...(cred ? { cookie: cred.cookie, 'x-csrf-token': cred.csrf } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function desafio() {
    const r = await requisitar('/auth/csrf');
    return {
      cookie: r.headers.getSetCookie()[0].split(';')[0],
      csrf: (await r.json()).csrfToken as string,
    };
  }
  async function login(email: string) {
    const r = await requisitar('/auth/login', 'POST', await desafio(), { email, senha });
    assert.equal(r.status, 200);
    const cabecalho = r.headers.getSetCookie().find((c) => c.startsWith('rebanho_sid='))!;
    assert.match(cabecalho, /HttpOnly/);
    assert.match(cabecalho, /SameSite=Lax/);
    return { cookie: cabecalho.split(';')[0], csrf: r.headers.get('X-CSRF-Token')! };
  }
  return { requisitar, desafio, login };
}
export type Cliente = ReturnType<typeof criarCliente>;
