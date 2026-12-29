import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { eq, sql } from 'drizzle-orm';
import { criarApp } from '../../src/app';
import { Banco } from '../../src/plataforma/banco';
import { auditoria, sessoes, usuarios } from '../../src/plataforma/schema';
import { UsuariosService } from '../../src/modulos/identidade/usuarios.service';
import { resumo } from '../../src/modulos/identidade/tokens';
import { migrar } from '../../src/cli/migrar';
import { prepararBase } from '../helpers/base';
import { criarCliente, type Cliente, type Credencial } from '../helpers/cliente';

let app: Awaited<ReturnType<typeof criarApp>>,
  base: Awaited<ReturnType<typeof prepararBase>>,
  requisitar: Cliente['requisitar'],
  desafio: Cliente['desafio'],
  login: Cliente['login'];
let admin: Credencial, operador: Credencial, consulta: Credencial, adminId: string;
const senha = randomBytes(24).toString('hex');
const conta = (perfil: 'ADMIN' | 'CONSULTA' | 'OPERADOR', nome: string) => ({
  nome,
  email: nome.toLowerCase() + '@example.test',
  perfil,
  senha,
});
const principal = conta('ADMIN', 'Principal'),
  leitor = conta('CONSULTA', 'Leitor'),
  operacional = conta('OPERADOR', 'Operacional');

before(async () => {
  base = await prepararBase();
  const prim = await new UsuariosService(base.banco).criar(principal);
  adminId = prim.id;
  app = await criarApp();
  await app.listen(0, '127.0.0.1');
  const url = 'http://127.0.0.1:' + (app.getHttpServer().address() as AddressInfo).port + '/api/v1';
  ({ requisitar, desafio, login } = criarCliente(url, senha));
  admin = await login(principal.email);
  for (const dto of [leitor, operacional])
    assert.equal((await requisitar('/usuarios', 'POST', admin, dto)).status, 201);
  consulta = await login(leitor.email);
  operador = await login(operacional.email);
});
after(async () => {
  await app?.close();
  await base?.fechar();
});

test('saúde consulta o banco e uma ficha exige sessão', async () => {
  assert.equal((await requisitar('/saude')).status, 200);
  const r = await requisitar('/animais/' + randomUUID());
  assert.equal(r.status, 401);
  const body = await r.json();
  assert.equal(body.requisicaoId, r.headers.get('X-Request-Id'));
});
test('sessão expõe somente os campos públicos e guarda um resumo do token', async () => {
  const r = await requisitar('/auth/eu', 'GET', admin);
  assert.deepEqual(await r.json(), { id: adminId, nome: 'Principal', perfil: 'ADMIN' });
  const token = admin.cookie.split('=')[1];
  const [sessao] = await base.banco.db.select().from(sessoes).where(eq(sessoes.usuarioId, adminId));
  assert.equal(sessao.resumo, resumo(token));
  const [u] = await base.banco.db.select().from(usuarios).where(eq(usuarios.id, adminId));
  assert.match(u.senhaHash, /^\$argon2id\$/);
  assert.equal(r.headers.get('X-CSRF-Token'), admin.csrf);
  assert.ok(Date.parse(r.headers.get('X-Sessao-Expira')!) > Date.now());
});
test('escritas exigem origem e CSRF inclusive no login', async () => {
  for (const extra of [{ 'x-csrf-token': '' }, { origin: 'http://origem.example' }] as Record<
    string,
    string
  >[]) {
    assert.equal(
      (
        await requisitar(
          '/auth/login',
          'POST',
          await desafio(),
          { email: principal.email, senha },
          extra,
        )
      ).status,
      403,
    );
    assert.equal((await requisitar('/auth/logout', 'POST', admin, {}, extra)).status, 403);
  }
  assert.equal((await requisitar('/auth/eu', 'GET', admin)).status, 200);
});
test('perfis são aplicados diretamente na API e DTO rejeita campos extras', async () => {
  assert.equal((await requisitar('/animais', 'POST', consulta, { brinco: '0047' })).status, 403);
  assert.equal((await requisitar('/usuarios', 'GET', operador)).status, 403);
  assert.equal((await requisitar('/usuarios', 'POST', operador, principal)).status, 403);
  const r = await requisitar('/animais', 'POST', operador, { brinco: '0047', campoExtra: 1 });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).campo, 'campoExtra');
  const lista = await (await requisitar('/usuarios', 'GET', admin)).json();
  assert.equal(lista.total, 3);
  assert.equal(lista.limite, 25);
  assert.ok(!JSON.stringify(lista).includes('senha'));
  for (const p of ['limite=101', 'pagina=0', 'ordenar=senha'])
    assert.equal((await requisitar('/usuarios?' + p, 'GET', admin)).status, 400);
});
test('entrada com caractere nulo ou corpo grande é recusada sem falha interna', async () => {
  const r = await requisitar('/animais', 'POST', operador, { brinco: '00\u000047' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).campo, 'brinco');
  assert.equal((await requisitar('/animais?busca=%00', 'GET', operador)).status, 400);
  const grande = await requisitar('/animais', 'POST', operador, { brinco: '0'.repeat(200000) });
  assert.equal(grande.status, 413);
  assert.equal((await grande.json()).codigo, 'CORPO_GRANDE');
});
test('S1-15 P0 | logs não contêm senha, cookie, token CSRF ou corpo de login', async (t) => {
  const linhas: string[] = [];
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug'] as const)
    t.mock.method(console, nivel, (...args: unknown[]) => linhas.push(args.map(String).join(' ')));
  for (const saida of [process.stdout, process.stderr]) {
    const escrever = saida.write.bind(saida) as (...args: unknown[]) => boolean;
    t.mock.method(saida, 'write', (...args: unknown[]) => {
      linhas.push(String(args[0]));
      return escrever(...args);
    });
  }
  const s = await login(leitor.email);
  const errada = 'senha-errada-' + randomUUID();
  const d = await desafio();
  const dados = { email: leitor.email, senha: errada };
  assert.equal((await requisitar('/auth/login', 'POST', d, dados)).status, 401);
  // Uma falha interna durante o login é o caso em que a API escreve no log.
  const falhaBanco = t.mock.method(app.get(Banco).db, 'transaction', () =>
    Promise.reject(new Error('falha simulada ' + errada)),
  );
  assert.equal((await requisitar('/auth/login', 'POST', d, dados)).status, 500);
  falhaBanco.mock.restore();
  assert.equal((await requisitar('/auth/logout', 'POST', s, {})).status, 204);
  const registro = linhas.join('\n');
  assert.match(registro, /"status":500/);
  for (const segredo of [senha, errada, s.cookie.split('=')[1], s.csrf, d.csrf, leitor.email])
    assert.ok(!registro.includes(segredo));
});
test('bloqueio e mudança de perfil revogam todas as sessões e preservam o último ADMIN', async () => {
  const mudar = (id: string, body: object) => requisitar('/usuarios/' + id, 'PATCH', admin, body);
  for (const campos of [{ ativo: false }, { perfil: 'OPERADOR' }])
    assert.equal((await mudar(adminId, { ...campos, versao: 1, motivo: 'Teste' })).status, 409);
  const dados = conta('OPERADOR', 'Temporario');
  const nova = await (await requisitar('/usuarios', 'POST', admin, dados)).json();
  const uma = await login(dados.email),
    outra = await login(dados.email);
  assert.equal(
    (await mudar(nova.id, { perfil: 'CONSULTA', versao: 1, motivo: 'Mudança de função' })).status,
    200,
  );
  for (const s of [uma, outra]) assert.equal((await requisitar('/auth/eu', 'GET', s)).status, 401);
  const s = await login(dados.email);
  assert.equal((await mudar(nova.id, { ativo: false, versao: 1, motivo: 'Teste' })).status, 409);
  assert.equal((await mudar(nova.id, { ativo: false, versao: 2, motivo: 'Fim do acesso' })).status, 200);
  assert.equal((await requisitar('/auth/eu', 'GET', s)).status, 401);
  const bloqueada = await requisitar('/auth/login', 'POST', await desafio(), {
    email: dados.email,
    senha,
  });
  const ausente = await requisitar('/auth/login', 'POST', await desafio(), {
    email: 'ausente@example.test',
    senha,
  });
  assert.equal(bloqueada.status, 401);
  assert.equal((await bloqueada.json()).mensagem, (await ausente.json()).mensagem);
});
test('logout e os dois prazos de expiração invalidam o cookie', async () => {
  const s = await login(leitor.email);
  const r = await requisitar('/auth/logout', 'POST', s, {});
  assert.equal(r.status, 204);
  assert.match(r.headers.getSetCookie()[0], /Expires=/i);
  assert.equal((await requisitar('/auth/eu', 'GET', s)).status, 401);
  for (const set of [
    { ultimaAtividade: sql`now()-interval '31 minutes'` },
    { expiraEm: sql`now()-interval '1 second'` },
  ]) {
    const exp = await login(leitor.email);
    await base.banco.db
      .update(sessoes)
      .set(set)
      .where(eq(sessoes.resumo, resumo(exp.cookie.split('=')[1])));
    assert.equal((await requisitar('/auth/eu', 'GET', exp)).status, 401);
  }
});
test('migração repetida mantém registros e auditoria não armazena segredos', async () => {
  await migrar(base.banco);
  const reg = JSON.stringify(await base.banco.db.select().from(auditoria));
  for (const segredo of [senha, admin.csrf, admin.cookie.split('=')[1], 'senhaHash'])
    assert.ok(!reg.includes(segredo));
  assert.equal((await requisitar('/auth/eu', 'GET', admin)).status, 200);
});
test('alterações concorrentes mantêm um administrador ativo', async () => {
  const dto = conta('ADMIN', 'Segundo');
  const novo = await (await requisitar('/usuarios', 'POST', admin, dto)).json();
  const outro = await login(dto.email);
  const resultados = await Promise.all(
    [
      [adminId, admin],
      [novo.id, outro],
    ].map(([id, s]) =>
      requisitar('/usuarios/' + id, 'PATCH', s as Credencial, {
        ativo: false,
        versao: 1,
        motivo: 'Teste de concorrência',
      }),
    ),
  );
  assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 409]);
});
test('limite de tentativas persiste entre requisições', async () => {
  const dados = { email: 'limite@example.test', senha: 'invalida' };
  for (let i = 0; i < 10; i++)
    assert.equal((await requisitar('/auth/login', 'POST', await desafio(), dados)).status, 401);
  assert.equal((await requisitar('/auth/login', 'POST', await desafio(), dados)).status, 429);
});
test('saúde retorna 503 sem detalhes se o banco estiver indisponível', async () => {
  const pool = app.get(Banco).pool;
  const ocupado = await pool.connect();
  try {
    // Uma conexão de teste usa uma base inexistente para exercitar a falha real da sonda.
    const { Pool } = await import('pg');
    const quebrado = new Pool({ host: '127.0.0.1', port: 1, connectionTimeoutMillis: 200 });
    const banco = app.get(Banco);
    Object.defineProperty(banco, 'pool', { value: quebrado, configurable: true });
    try {
      const r = await requisitar('/saude');
      assert.equal(r.status, 503);
      const e = await r.json();
      assert.equal(e.codigo, 'INDISPONIVEL');
      assert.ok(!JSON.stringify(e).includes('ECONN'));
    } finally {
      Object.defineProperty(banco, 'pool', { value: pool, configurable: true });
      await quebrado.end();
    }
  } finally {
    ocupado.release();
  }
});
