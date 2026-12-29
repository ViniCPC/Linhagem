import 'reflect-metadata';
import { expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { verify } from 'argon2';
import { migrar } from '../../src/cli/migrar';
import { Banco } from '../../src/plataforma/banco';
import { animais, sessoes, usuarios } from '../../src/plataforma/schema';
import * as tempo from '../../src/plataforma/tempo';
import { resumo } from '../../src/modulos/identidade/tokens';

import {
  admin,
  campo,
  leitura,
  app,
  base,
  ficha,
  senha,
  entrar,
  ler,
  escrever,
  autenticar,
  cookie,
  administrador,
  operador,
  consulta,
} from '../helpers/suporte';
test('S1-01 P0 | migrar a base vazia e repetir preserva tabelas, versões e registros', async () => {
  const estado = async () => {
    const tabelas = await base.banco.pool.query(
      "select tablename from pg_tables where schemaname='public' order by tablename",
    );
    const aplicadas = await base.banco.pool.query(
      'select id, hash, created_at from drizzle.__drizzle_migrations order by id',
    );
    return { tabelas: tabelas.rows.map((r) => r.tablename), aplicadas: aplicadas.rows };
  };
  const primeira = await estado();
  expect(primeira.tabelas).toEqual(
    expect.arrayContaining(['usuarios', 'sessoes', 'auditoria', 'animais']),
  );
  expect(new Set(primeira.tabelas).size).toBe(primeira.tabelas.length);
  expect(primeira.aplicadas.length).toBeGreaterThan(0);
  await migrar(base.banco);
  expect(await estado()).toEqual(primeira);
  expect(await base.banco.db.$count(usuarios)).toBe(3);
});

test('S1-02 P0 | saúde disponível e falha de banco com resposta pública limitada', async () => {
  await ler('/saude').expect(200, { estado: 'disponivel' });
  const pool = app.get(Banco).pool;
  const erro = jest.spyOn(pool, 'query').mockImplementationOnce(() => {
    throw new Error('falha privada de teste');
  });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const r = await ler('/saude').expect(503);
  expect(r.body).toEqual({
    codigo: 'INDISPONIVEL',
    mensagem: 'Serviço temporariamente indisponível.',
    requisicaoId: expect.any(String),
  });
  expect(erro).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalled();
  await ler('/saude').expect(200);
});

test('S1-03 P0 | cookie identifica o usuário e limita os campos públicos', async () => {
  for (const [s, conta] of [
    [admin, administrador],
    [campo, operador],
    [leitura, consulta],
  ] as const) {
    await ler('/auth/eu', s).expect(200, { id: s.id, nome: conta.nome, perfil: conta.perfil });
  }
});
test('S1-04 P0 | senha incorreta e e-mail ausente têm a mesma falha sem criar sessão', async () => {
  const antes = await base.banco.db.$count(sessoes);
  for (const email of [operador.email, 'ausente@example.test']) {
    const r = await autenticar(email, 'incorreta');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({
      codigo: 'CREDENCIAIS_INVALIDAS',
      mensagem: 'E-mail ou senha inválidos.',
      requisicaoId: expect.any(String),
    });
    expect(r.get('set-cookie')).toBeUndefined();
  }
  expect(await base.banco.db.$count(sessoes)).toBe(antes);
});
test('S1-05 P0 | consulta anônima e criação administrativa por operador são recusadas', async () => {
  await ler('/auth/eu').expect(401);
  await escrever('/usuarios', campo, { ...consulta, email: 'nova@example.test' }).expect(403);
  expect(await base.banco.db.$count(usuarios)).toBe(3);
});
test('S1-06 P0 | logout remove a sessão e impede reutilização do cookie', async () => {
  const contar = async () =>
    (await base.banco.pool.query('select 1 from sessoes where usuario_id=$1', [campo.id])).rowCount;
  await ler('/auth/eu', campo).expect(200);
  expect(await contar()).toBe(1);
  const r = await escrever('/auth/logout', campo, {}).expect(204);
  expect(cookie(r, '__Host-rebanho')).toMatch(/^__Host-rebanho=;.*Expires=/i);
  expect(await contar()).toBe(0);
  await ler('/auth/eu', campo).expect(401);
});
test('S1-07 P0 | bloqueio e rebaixamento preservam o único administrador', async () => {
  for (const alteracao of [{ ativo: false }, { perfil: 'CONSULTA' }]) {
    const r = await escrever(
      '/usuarios/' + admin.id,
      admin,
      { ...alteracao, versao: 1, motivo: 'Teste' },
      'patch',
    ).expect(409);
    expect(r.body.codigo).toBe('ULTIMO_ADMIN');
    const ativos = await base.banco.pool.query(
      "select id, versao from usuarios where perfil='ADMIN' and ativo",
    );
    expect(ativos.rows).toEqual([{ id: admin.id, versao: 1 }]);
  }
});
test('S1-08 P0 | bloquear um operador impede gravação com seu cookie anterior', async () => {
  await escrever(
    '/usuarios/' + campo.id,
    admin,
    { ativo: false, versao: 1, motivo: 'Teste' },
    'patch',
  ).expect(200);
  await escrever('/animais', campo, ficha).expect(401);
  expect(await base.banco.db.$count(animais)).toBe(0);
  expect(await base.banco.db.$count(sessoes)).toBe(2);
});
test('S1-09 P0 | sem CSRF ou com origem indevida, a ficha mantém conteúdo e versão', async () => {
  const criada = await escrever('/animais', campo, ficha).expect(201);
  const rota = '/animais/' + criada.body.id;
  const mudar = () => escrever(rota, admin, { versao: 1, motivo: 'Teste', nome: 'Outro' }, 'patch');
  await mudar().unset('X-CSRF-Token').expect(403);
  await mudar().set('Origin', 'https://outra.example.test').expect(403);
  await ler(rota, leitura).expect(200, criada.body);
});
test('S1-10 P0 | HTTPS em produção emite cookie protegido e restrito ao host', async () => {
  const resposta = await autenticar(operador.email);
  expect(resposta.status).toBe(200);
  const atributos = cookie(resposta, '__Host-rebanho').split('; ').slice(1);
  expect(atributos).toEqual(expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']));
  expect(atributos.some((a: string) => a.startsWith('Domain='))).toBe(false);
});
test('S1-11 P0 | senhas iguais recebem hashes Argon2id diferentes e verificáveis', async () => {
  const contas = await base.banco.db.select().from(usuarios);
  expect(contas).toHaveLength(3);
  expect(new Set(contas.map((c) => c.senhaHash)).size).toBe(3);
  expect(JSON.stringify(contas).includes(senha)).toBe(false);
  for (const conta of contas) {
    expect(conta.senhaHash.startsWith('$argon2id$')).toBe(true);
    expect(await verify(conta.senhaHash, senha)).toBe(true);
  }
});
test('S1-12 P0 | inatividade e prazo absoluto vencem independentemente', async () => {
  // Deslocar os instantes no PostgreSQL simula tempo decorrido sem mudar o relógio da máquina.
  const sql = base.banco.pool;
  const inicial = await sql.query(
    'select extract(epoch from expira_em - ultima_atividade)::int as segundos from sessoes where usuario_id=$1',
    [campo.id],
  );
  expect(inicial.rows[0].segundos).toBe(28800);
  await sql.query(
    "update sessoes set ultima_atividade=now()-interval '29 minutes' where usuario_id=$1",
    [campo.id],
  );
  await ler('/auth/eu', campo).expect(200);
  await sql.query(
    "update sessoes set ultima_atividade=now()-interval '31 minutes' where usuario_id=$1",
    [campo.id],
  );
  await ler('/auth/eu', campo).expect(401);
  await sql.query(
    "update sessoes set ultima_atividade=now()-interval '1 minute', expira_em=expira_em-interval '8 hours 1 second' where usuario_id=$1",
    [leitura.id],
  );
  await ler('/auth/eu', leitura).expect(401);
  await ler('/auth/eu', admin).expect(200);
});
test('S1-13 P1 | limite por conta e liberação após a janela de 15 minutos', async () => {
  // O primeiro login da conta já consumiu uma tentativa.
  for (let i = 1; i < 10; i++) expect((await autenticar(operador.email, 'incorreta')).status).toBe(401);
  const bloqueio = await autenticar(operador.email);
  expect(bloqueio.status).toBe(429);
  expect(bloqueio.body.codigo).toBe('LIMITE_TENTATIVAS');
  const chave = resumo('conta:' + operador.email);
  const janela = await base.banco.pool.query(
    'select extract(epoch from expira_em-now())::int as segundos from tentativas_login where chave=$1',
    [chave],
  );
  expect(janela.rows[0].segundos).toBeGreaterThan(870);
  expect(janela.rows[0].segundos).toBeLessThanOrEqual(900);
  await base.banco.pool.query(
    "update tentativas_login set expira_em=expira_em-interval '15 minutes 1 second' where chave=$1",
    [chave],
  );
  await ler('/auth/eu', await entrar(operador.email)).expect(200);
});

test('S2-01 P0 | cadastro e consulta mantêm UUID, brinco textual e nascimento desconhecido', async () => {
  const r = await escrever('/animais', campo, ficha).expect(201);
  expect(r.body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(r.body).toMatchObject(ficha);
  await ler('/animais/' + r.body.id, leitura).expect(200, r.body);
});
test('S2-03 P0 | o índice recusa duplicação em outra conexão e a API responde 409', async () => {
  const r = await escrever('/animais', campo, ficha).expect(201);
  // A base e o Nest usam pools independentes, conectados ao mesmo banco de teste.
  await expect(
    base.banco.pool.query("insert into animais (brinco) values ('0047')"),
  ).rejects.toMatchObject({ code: '23505', constraint: 'animais_brinco_local_idx' });
  const conflito = await escrever('/animais', campo, { ...ficha, brinco: ' 0047 ' }).expect(409);
  expect(conflito.body).toMatchObject({ codigo: 'BRINCO_EM_USO', campo: 'brinco' });
  expect((await base.banco.pool.query('select id,brinco from animais')).rows).toEqual([
    { id: r.body.id, brinco: '0047' },
  ]);
});
test('S2-04 P0 | brinco vazio ou em branco não cria ficha parcial', async () => {
  for (const brinco of ['', '   ']) {
    const r = await escrever('/animais', campo, { ...ficha, brinco }).expect(400);
    expect(r.body.campo).toBe('brinco');
  }
  expect(await base.banco.db.$count(animais)).toBe(0);
});
test('S2-05 P1 | nascimento respeita o dia civil da fazenda com relógio fixo', async () => {
  const hoje = tempo.dataNaFazenda(new Date('2026-01-01T02:45:00Z'));
  expect(hoje).toBe('2025-12-31');
  jest.spyOn(tempo, 'dataNaFazenda').mockReturnValue(hoje);
  const futura = await escrever('/animais', campo, { ...ficha, nascimento: '2026-01-01' }).expect(400);
  expect(futura.body).toMatchObject({ campo: 'nascimento', codigo: 'DATA_FUTURA' });
  const conhecida = await escrever('/animais', campo, { ...ficha, nascimento: hoje }).expect(201);
  const lacuna = await escrever('/animais', campo, { ...ficha, brinco: '47' }).expect(201);
  expect([conhecida.body.nascimento, lacuna.body.nascimento]).toEqual([hoje, null]);
  expect(await base.banco.db.$count(animais)).toBe(2);
});
test('S2-06 P1 | busca mostra as duas homônimas com seus brincos e UUIDs', async () => {
  const ids: string[] = [];
  for (const brinco of ['0047', '47']) {
    const r = await escrever('/animais', campo, { ...ficha, brinco }).expect(201);
    ids.push(r.body.id);
  }
  await escrever('/animais', campo, { ...ficha, brinco: '0099', nome: 'Aurora' }).expect(201);
  const r = await ler('/animais?busca=mimosa', leitura).expect(200);
  expect(r.body.total).toBe(2);
  expect(r.body.itens).toEqual(
    ['0047', '47'].map((brinco, i) => expect.objectContaining({ ...ficha, brinco, id: ids[i] })),
  );
});
test('S2-07 P0 | identidade e versão externas são rejeitadas mesmo isoladamente', async () => {
  for (const extras of [{ id: randomUUID() }, { versao: 9 }, { id: randomUUID(), versao: 1 }]) {
    const r = await escrever('/animais', campo, { ...ficha, ...extras }).expect(400);
    expect(Object.keys(extras)).toContain(r.body.campo);
  }
  expect(await base.banco.db.$count(animais)).toBe(0);
});
test('S2-08 P1 | UUID ausente e inválido têm erros públicos distintos', async () => {
  for (const [id, status] of [
    [randomUUID(), 404],
    ['invalido', 400],
  ] as const) {
    const r = await ler('/animais/' + id, leitura).expect(status);
    expect(r.body).toEqual({
      codigo: expect.any(String),
      mensagem: expect.any(String),
      requisicaoId: r.headers['x-request-id'],
    });
    expect(r.body.mensagem).not.toMatch(/stack|postgres|select |exception|node_modules/i);
  }
});
