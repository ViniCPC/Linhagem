import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { verificarPublicacao } from '../../src/cli/publicacao';
import { UsuariosService } from '../../src/modulos/identidade/usuarios.service';
import { situacaoDoEsquema } from '../../src/plataforma/esquema';
import { versao } from '../../src/plataforma/config';
import { prepararBase } from '../helpers/base';

// Usa o pacote gerado por npm run build, no modo de produção e em um processo próprio.
const publicada = 'https://piloto.example.test';
const senha = randomBytes(24).toString('hex');
let base: Awaited<ReturnType<typeof prepararBase>>, url: string, porta: number;
const processos: ChildProcess[] = [];
async function portaLivre() {
  const livre = createServer();
  await new Promise<void>((r) => livre.listen(0, '127.0.0.1', r));
  const { port } = livre.address() as AddressInfo;
  await new Promise((r) => livre.close(r));
  return port;
}
async function iniciar(ambiente: Record<string, string> = {}) {
  const processo = spawn(process.execPath, ['dist/api/src/main.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      APP_ORIGIN: publicada,
      PORT: String(porta),
      PROXIES: '1',
      ...ambiente,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  processos.push(processo);
  let saida = '';
  return new Promise<{ codigo: number | null; saida: string }>((ok) => {
    for (const fluxo of [processo.stdout!, processo.stderr!])
      fluxo.on('data', (d) => {
        saida += d;
        if (saida.includes('em execução')) ok({ codigo: null, saida });
      });
    processo.on('close', (codigo) => ok({ codigo, saida }));
  });
}
before(async () => {
  base = await prepararBase();
  await new UsuariosService(base.banco).criar({
    nome: 'Administração',
    email: 'admin@example.test',
    senha,
    perfil: 'ADMIN',
  });
  porta = await portaLivre();
  url = 'http://127.0.0.1:' + porta;
  const { codigo, saida } = await iniciar();
  assert.equal(codigo, null, saida);
  assert.ok(saida.includes(versao));
});
after(async () => {
  for (const p of processos)
    if (p.exitCode === null) {
      const fim = new Promise((r) => p.on('close', r));
      p.kill();
      await fim;
    }
  await base?.fechar();
});

test('a verificação da publicação percorre entrada, painel, saída e sessão revogada', async () => {
  const itens = await verificarPublicacao(url, 'admin@example.test', senha, publicada);
  assert.deepEqual(
    itens.filter((i) => !i.ok),
    [],
  );
  assert.equal(itens.length, 10);
  assert.equal(itens.find((i) => i.item === 'Versão publicada')?.obtido, versao);
  const errada = await verificarPublicacao(url, 'admin@example.test', 'senha-incorreta', publicada);
  assert.equal(errada.at(-1)?.ok, false);
});

test('a tela vem da mesma origem, sem expor a API nem mascarar arquivos ausentes', async () => {
  const pagina = await fetch(url + '/relatorios/leite?visao=TANQUE');
  const html = await pagina.text();
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get('content-security-policy')!, /default-src 'self'/);
  assert.equal(pagina.headers.get('cache-control'), 'no-cache');
  // A política não permite código dentro da página.
  assert.doesNotMatch(html, /onload=|<script>/);
  const [programa] = /main-[A-Z0-9]+\.js/.exec(html)!;
  const script = await fetch(`${url}/${programa}`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('cache-control')!, /immutable/);
  await script.arrayBuffer();
  assert.equal((await fetch(url + '/chunk-ANTIGO00.js')).status, 404);
  assert.equal((await fetch(url + '/.env')).status, 404);
  const ausente = await fetch(url + '/api/v1/inexistente');
  assert.equal(ausente.status, 404);
  assert.match(ausente.headers.get('content-type')!, /json/);
  assert.deepEqual(await (await fetch(url + '/api/v1/saude')).json(), { estado: 'disponivel' });
});

test('o limite de entrada separa os aparelhos atrás do servidor de passagem', async () => {
  const tentar = async (ip: string, conta: string) => {
    const desafio = await fetch(url + '/api/v1/auth/csrf');
    const { csrfToken } = await desafio.json();
    const r = await fetch(url + '/api/v1/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: publicada,
        cookie: desafio.headers.getSetCookie()[0].split(';')[0],
        'x-csrf-token': csrfToken,
        'x-forwarded-for': ip,
      },
      body: JSON.stringify({ email: conta, senha: 'x' }),
    });
    return r.status;
  };
  await base.banco.db.execute(sql`truncate tentativas_login`);
  assert.equal(await tentar('10.0.0.1', 'a@example.test'), 401);
  assert.equal(await tentar('10.0.0.2', 'b@example.test'), 401);
  // Uma linha por aparelho e uma por conta. Um só endereço somaria três linhas.
  const { rows } = await base.banco.db.execute(sql`select count(*)::int n from tentativas_login`);
  assert.equal(rows[0].n, 4);
  // Um endereço inventado pelo aparelho fica antes do que o servidor de passagem acrescenta.
  assert.equal(await tentar('1.2.3.4, 10.0.0.1', 'a@example.test'), 401);
  const depois = await base.banco.db.execute(sql`select count(*)::int n from tentativas_login`);
  assert.equal(depois.rows[0].n, 4);
});

test('a versão não inicia com migração pendente nem com configuração insegura', async () => {
  const outra = { PORT: String(await portaLivre()) };
  const semHttps = await iniciar({ ...outra, APP_ORIGIN: 'http://piloto.example.test' });
  assert.equal(semHttps.codigo, 1);
  const semPasta = await iniciar({ ...outra, ARQUIVOS_DIR: '' });
  assert.equal(semPasta.codigo, 1);
  const { rows } = await base.banco.db.execute<{ created_at: string }>(
    sql`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations) returning *`,
  );
  try {
    const pendente = await iniciar(outra);
    assert.equal(pendente.codigo, 1);
    const { pendentes } = await situacaoDoEsquema(base.banco.pool);
    assert.equal(pendentes.length, 1);
    assert.ok(pendente.saida.includes('Faltam migrações neste banco: ' + pendentes[0]));
  } finally {
    const { id, hash, created_at } = rows[0] as { id: number; hash: string; created_at: string };
    await base.banco.db.execute(
      sql`insert into drizzle.__drizzle_migrations values (${id}, ${hash}, ${created_at})`,
    );
  }
  // Voltar para uma versão anterior é possível, com aviso para conferir a compatibilidade.
  await base.banco.db.execute(
    sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('futura', 9999999999999)`,
  );
  const anterior = await iniciar(outra);
  assert.equal(anterior.codigo, null, anterior.saida);
  assert.match(anterior.saida, /mais nova\(s\) que a versão/);
});
