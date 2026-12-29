import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { criarApp } from '../../src/app';
import { migrar } from '../../src/cli/migrar';
import { Banco } from '../../src/plataforma/banco';
import { origem, versao } from '../../src/plataforma/config';
import {
  Aviso,
  conferir,
  copiar,
  lerManifesto,
  listarCopias,
  pastaPg,
  restaurar,
  verificarUltima,
} from '../../src/plataforma/copias';
import { concederAcesso, pastaMigracoes, situacaoDoEsquema } from '../../src/plataforma/esquema';
import { prepararApi, type Api } from '../helpers/api';
import { criarCliente, type Credencial } from '../helpers/cliente';
import { amostras, digest } from '../fixtures/amostras';

const temFerramentas = !spawnSync(join(pastaPg(), 'pg_dump'), ['--version']).error;
// Na integração contínua a ausência é uma falha. No computador, o teste avisa e segue.
const opcoes = {
  skip: !temFerramentas && !process.env.CI ? 'pg_dump não encontrado. Defina PG_BIN.' : false,
};
const recusa = (texto: RegExp) => (erro: unknown) => erro instanceof Aviso && texto.test(erro.message);
const pdf = Buffer.from('%PDF-1.4\n% Laudo fictício de recuperação\n%%EOF\n');
let api: Api, raiz: string, controle: Client;
let animal: { id: string }, lote: { id: string };
const anexos: { id: string; sha256: string; tipo: string }[] = [];
const caderno = Array.from({ length: 10 }, (_, i) => ({
  brinco: String(47 + i).padStart(4, '0'),
  nome: i ? 'Matriz ' + i : 'Mimosa',
  sexo: 'F',
  nascimento: '2022-05-04',
}));
const bancos: string[] = [];
const local = () => ({ url: process.env.DATABASE_URL!, arquivos: api.base.arquivos });

async function novoBanco() {
  const nome = 'rebanho_ci_' + randomUUID().replaceAll('-', '');
  await controle.query('create database ' + nome + ' template template0');
  bancos.push(nome);
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/' + nome;
  return url.href;
}
async function comAmbiente<T>(url: string, arquivos: string, usar: () => Promise<T>) {
  const anterior = { url: process.env.DATABASE_URL, arquivos: process.env.ARQUIVOS_DIR };
  process.env.DATABASE_URL = url;
  process.env.ARQUIVOS_DIR = arquivos;
  try {
    return await usar();
  } finally {
    process.env.DATABASE_URL = anterior.url;
    process.env.ARQUIVOS_DIR = anterior.arquivos;
  }
}
async function comBanco<T>(url: string, usar: (c: Client) => Promise<T>) {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return await usar(c);
  } finally {
    await c.end();
  }
}
const mover = async (url: string, quem: Credencial, tipo: string, quantidade: number) => {
  const r = await fetch(`${url}/lotes/${lote.id}/movimentos`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: origem,
      cookie: quem.cookie,
      'x-csrf-token': quem.csrf,
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({ tipo, quantidade, motivo: 'Teste' }),
  });
  assert.equal(r.status, 201, await r.clone().text());
};
async function anexar(
  url: string,
  quem: Credencial,
  animalId: string,
  conteudo: Buffer,
  nome = 'laudo.pdf',
  tipo = 'application/pdf',
) {
  const r = await fetch(`${url}/documentos?animalId=${animalId}&nome=${encodeURIComponent(nome)}`, {
    method: 'POST',
    headers: {
      'content-type': tipo,
      origin: origem,
      cookie: quem.cookie,
      'x-csrf-token': quem.csrf,
    },
    body: new Uint8Array(conteudo),
  });
  assert.equal(r.status, 201);
  return r.json();
}
before(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'rebanho-operacao-'));
  api = await prepararApi();
  controle = new Client({ connectionString: process.env.DATABASE_URL });
  await controle.connect();
  animal = await api.criar(caderno[0]);
  for (const linha of caderno.slice(1)) await api.criar(linha);
  await api.enviar(
    `/animais/${animal.id}/producoes`,
    'POST',
    { data: '2026-01-15', litros: '21.50', origem: 'Caderno' },
    201,
  );
  const fornecedor = await api.enviar('/fornecedores', 'POST', { nome: 'Central' }, 201);
  const touro = await api.enviar('/touros', 'POST', { nome: 'Trovão', central: 'A', codigo: '1' }, 201);
  lote = await api.enviar(
    '/lotes',
    'POST',
    {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo: '0001',
      localizacao: 'Botijão 1',
      custoSituacao: 'DESCONHECIDO',
    },
    201,
  );
  await mover(api.url, api.admin, 'ENTRADA', 10);
  await mover(api.url, api.admin, 'SAIDA', 3);
  await api.enviar(
    '/lotes',
    'POST',
    {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo: 'SEM-MOVIMENTO',
      localizacao: 'Botijão 2',
      custoSituacao: 'DESCONHECIDO',
    },
    201,
  );
  for (const a of await amostras()) {
    const doc = await anexar(api.url, api.operador, animal.id, a.bytes, a.nome, a.tipo);
    assert.equal(doc.sha256, digest(a.bytes));
    anexos.push({ id: doc.id, sha256: doc.sha256, tipo: a.tipo });
  }
});
after(async () => {
  for (const nome of bancos) await controle?.query(`drop database if exists ${nome} with (force)`);
  await controle?.end();
  await api?.fechar();
  if (raiz) await rm(raiz, { recursive: true, force: true });
});

test('S8-06 e S8-11 | dez fichas do caderno fictício e todos os saldos', async () => {
  const fichas = await api.enviar('/animais', 'GET', undefined, 200);
  assert.deepEqual(
    fichas.itens.map(({ brinco, nome, sexo, nascimento }: (typeof caderno)[number]) => ({
      brinco,
      nome,
      sexo,
      nascimento,
    })),
    caderno,
  );
  const { rows } = await controle.query(
    `select l.saldo,coalesce(sum(m.variacao),0)::int as extrato,count(m.id)::int as movimentos from lotes l left join movimentos m on m.lote_id=l.id group by l.id order by l.codigo`,
  );
  assert.deepEqual(rows, [
    { saldo: 7, extrato: 7, movimentos: 2 },
    { saldo: 0, extrato: 0, movimentos: 0 },
  ]);
});
test(
  'S8-03, S8-04 e S8-05 | a cópia restaurada tem ficha, histórico, anexo, extrato e painel iguais',
  opcoes,
  async () => {
    const rotas = [
      '/animais',
      '/auditoria?entidade=animais',
      `/animais/${animal.id}`,
      `/animais/${animal.id}/historico`,
      `/animais/${animal.id}/producoes?de=2026-01-01&ate=2026-01-31`,
      `/documentos?animalId=${animal.id}`,
      `/lotes/${lote.id}/movimentos`,
      '/relatorios/estoque',
      '/relatorios/rebanho',
      '/painel?de=2026-01-01&ate=2026-01-31',
    ];
    const ler = async (url: string, quem: Credencial) =>
      Promise.all(
        rotas.map(async (rota) => {
          const r = await fetch(url + rota, { headers: { cookie: quem.cookie } });
          assert.equal(r.status, 200, rota);
          return r.json();
        }),
      );
    const antes = await ler(api.url, api.admin);
    const { destino, manifesto } = await copiar(local(), join(raiz, 'copias'));
    assert.equal(manifesto.versao, versao);
    assert.deepEqual(manifesto.estoque, { doses: 7, extrato: 7, divergentes: 0 });
    assert.equal(manifesto.documentos.length, 3);
    assert.ok(!('sessoes' in manifesto.tabelas));
    // Uma mudança posterior não aparece na cópia.
    await api.criar({ brinco: '9999' });
    const url = await novoBanco();
    const arquivos = join(raiz, 'arquivos-restaurados');
    const { situacao, duracaoMs } = await restaurar(destino, { url, arquivos });
    assert.deepEqual([situacao.documentos, situacao.ausentes, situacao.semRegistro], [3, [], []]);
    assert.ok(duracaoMs > 0);
    await comAmbiente(url, arquivos, async () => {
      const app = await criarApp();
      try {
        await app.listen(0, '127.0.0.1');
        const nova = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
        for (const quem of [api.admin, api.operador, api.consulta]) {
          const r = await fetch(nova + '/auth/eu', { headers: { cookie: quem.cookie } });
          assert.equal(r.status, 401);
        }
        // A senha continua a mesma, então a pessoa entra de novo.
        const admin = await criarCliente(nova, api.senha).login('admin@example.test');
        assert.deepEqual(await ler(nova, admin), antes);
        for (const d of anexos) {
          const r = await fetch(nova + '/documentos/' + d.id + '/arquivo', {
            headers: { cookie: admin.cookie },
          });
          assert.equal(r.status, 200);
          assert.equal(r.headers.get('content-type'), d.tipo);
          assert.equal(digest(Buffer.from(await r.arrayBuffer())), d.sha256);
        }
        console.log(
          'Ensaio S8',
          JSON.stringify({
            versao,
            esquema: manifesto.esquema.ultima,
            inicio: manifesto.inicio,
            restauracaoMs: duracaoMs,
            contagens: Object.fromEntries(
              ['animais', 'auditoria', 'lotes', 'movimentos', 'documentos'].map((t) => [
                t,
                manifesto.tabelas[t].linhas,
              ]),
            ),
            estoque: manifesto.estoque,
          }),
        );
        // A instalação restaurada aceita novos registros, com a sequência do extrato no lugar certo.
        await mover(nova, admin, 'SAIDA', 1);
        const trilha = await fetch(nova + '/auditoria?acao=RESTAURACAO', {
          headers: { cookie: admin.cookie },
        });
        assert.equal((await trilha.json()).total, 1);
      } finally {
        await app.close();
      }
    });
  },
);

test('cópia feita durante lançamentos continua coerente', opcoes, async () => {
  let parar = false;
  let feitos = 0;
  const lancar = (async () => {
    while (!parar) {
      await mover(api.url, api.admin, feitos % 2 ? 'SAIDA' : 'ENTRADA', 1);
      feitos++;
    }
  })();
  const { destino, manifesto } = await copiar(local(), join(raiz, 'em-uso'));
  parar = true;
  await lancar;
  assert.ok(feitos > 0);
  assert.equal(manifesto.estoque.divergentes, 0);
  // A restauração compara o conteúdo de cada tabela com o manifesto do mesmo instante.
  await restaurar(destino, { url: await novoBanco(), arquivos: join(raiz, 'arquivos-em-uso') });
});

test('S8-07 | a restauração recusa destino ocupado e cópia alterada ou incompleta', opcoes, async () => {
  const { destino } = await copiar(local(), join(raiz, 'recusas'));
  const vazia = join(raiz, 'vazia');
  await assert.rejects(restaurar(destino, { ...local(), arquivos: vazia }), recusa(/não está vazio/));
  const url = await novoBanco();
  await assert.rejects(restaurar(destino, { ...local(), url }), recusa(/não está vazia/));
  const alterar = async (nome: string, mudar: (pasta: string) => Promise<unknown>, texto: RegExp) => {
    const pasta = join(raiz, nome);
    await mkdir(join(pasta, 'arquivos'), { recursive: true });
    for (const item of ['banco.dump', 'manifesto.json'])
      await writeFile(join(pasta, item), await readFile(join(destino, item)));
    for (const item of await readdir(join(destino, 'arquivos')))
      await writeFile(join(pasta, 'arquivos', item), await readFile(join(destino, 'arquivos', item)));
    await mudar(pasta);
    await assert.rejects(restaurar(pasta, { url, arquivos: vazia }), recusa(texto));
  };
  const [chave] = await readdir(join(destino, 'arquivos'));
  await alterar(
    'dump-alterado',
    async (p) => {
      const dump = await readFile(join(p, 'banco.dump'));
      dump[dump.length - 20] ^= 1;
      await writeFile(join(p, 'banco.dump'), dump);
    },
    /cópia do banco/,
  );
  await alterar('sem-anexo', (p) => rm(join(p, 'arquivos', chave)), /documento/);
  await alterar('anexo-alterado', (p) => writeFile(join(p, 'arquivos', chave), 'x'), /documento/);
  await alterar('sem-manifesto', (p) => rm(join(p, 'manifesto.json')), /manifesto/);
  // Nada foi escrito nas tentativas recusadas.
  await comBanco(url, async (c) => {
    const { rows } = await c.query("select count(*)::int n from pg_tables where schemaname='public'");
    assert.equal(rows[0].n, 0);
  });
});

test('anexo perdido impede a cópia, é apontado na conferência e não deixa sobras', opcoes, async () => {
  const pasta = join(raiz, 'com-falha');
  const [chave] = (await readdir(api.base.arquivos)).filter((n) => n !== 'recebendo');
  const guardado = join(raiz, 'guardado');
  await rename(join(api.base.arquivos, chave), guardado).catch(async () => {
    await cp(join(api.base.arquivos, chave), guardado);
    await rm(join(api.base.arquivos, chave));
  });
  try {
    await assert.rejects(copiar(local(), pasta), recusa(/ausente ou alterado/));
    assert.deepEqual(await readdir(pasta), []);
    assert.deepEqual((await conferir(local())).ausentes, [chave]);
  } finally {
    await writeFile(join(api.base.arquivos, chave), await readFile(guardado));
  }
  await writeFile(join(api.base.arquivos, 'solto'), 'x');
  const situacao = await conferir(local());
  assert.deepEqual([situacao.ausentes, situacao.semRegistro], [[], ['solto']]);
  await rm(join(api.base.arquivos, 'solto'));
});

test('S8-08 | a vigilância acusa cópia antiga e a retenção preserva as mais novas', opcoes, async () => {
  const pasta = join(raiz, 'retencao');
  await assert.rejects(verificarUltima(pasta, 26), recusa(/nenhuma cópia/));
  const { destino } = await copiar(local(), pasta);
  const manifesto = await lerManifesto(destino);
  const envelhecer = async (nome: string, inicio: string) => {
    const antiga = join(pasta, nome);
    await rename(destino, antiga);
    await writeFile(join(antiga, 'manifesto.json'), JSON.stringify({ ...manifesto, inicio }));
  };
  await envelhecer('2026-01-01T030000Z', '2026-01-01T03:00:00.000Z');
  await assert.rejects(verificarUltima(pasta, 26), recusa(/tem \d+ horas.*2026-01-01T03:00:00/));
  // O agendador pode encaminhar esta saída à pessoa de plantão. No ensaio só capturamos o aviso.
  const alerta = spawnSync(process.execPath, ['dist/api/src/cli/copia.js', 'verificar', '26'], {
    env: { ...process.env, COPIAS_DIR: pasta },
    encoding: 'utf8',
  });
  assert.equal(alerta.status, 1);
  assert.match(alerta.stderr, /Última cópia íntegra em 2026-01-01T03:00:00/);
  await mkdir(join(pasta, '2026-01-02T030000Z'));
  await mkdir(join(pasta, 'anotacoes'));
  const { destino: nova } = await copiar(local(), pasta, 2);
  assert.deepEqual(await listarCopias(pasta), [join(pasta, '2026-01-02T030000Z'), nova]);
  assert.ok((await readdir(pasta)).includes('anotacoes'));
  assert.equal((await verificarUltima(pasta, 26)).ultima, nova);
});

test('S8-02 | a migração exige cópia recente deste banco e roda uma vez', opcoes, async () => {
  const daApi = local();
  const url = await novoBanco();
  const arquivos = join(raiz, 'arquivos-migracao');
  await mkdir(arquivos);
  // Reproduz o banco da versão anterior, sem a última migração.
  const parcial = join(raiz, 'migracoes');
  await mkdir(join(parcial, 'meta'), { recursive: true });
  const diario = JSON.parse(await readFile(join(pastaMigracoes, 'meta/_journal.json'), 'utf8'));
  const [ultima] = diario.entries.splice(-1);
  await writeFile(join(parcial, 'meta/_journal.json'), JSON.stringify(diario));
  for (const { tag } of diario.entries)
    await writeFile(join(parcial, tag + '.sql'), await readFile(join(pastaMigracoes, tag + '.sql')));
  await comBanco(url, (c) => migrate(drizzle(c), { migrationsFolder: parcial }));
  await comAmbiente(url, arquivos, async () => {
    const banco = new Banco();
    const copias = join(raiz, 'antes-de-migrar');
    try {
      // Dados anteriores a 0008. Não usar o modelo novo para semear a estrutura antiga.
      await banco.pool.query(`
 with u as (insert into usuarios(nome,email,senha_hash,perfil) values('Ensaio','migracao@example.test','sem-acesso','ADMIN') returning id),
 a as (insert into animais(origem,nome,sexo) values('EXTERNO','Raio','M') returning id),
 t as (insert into touros(animal_id,central,codigo) select id,'A','T1' from a returning id),
 f as (insert into fornecedores(nome) values('Amostra') returning id),
 l as (insert into lotes(touro_id,fornecedor_id,codigo,localizacao,custo_situacao,saldo) select t.id,f.id,'L1','A','DESCONHECIDO',7 from t,f returning id)
 insert into movimentos(lote_id,tipo,variacao,saldo_apos,motivo,autor_id) select l.id,'ENTRADA',7,7,'Abertura',u.id from l,u`);
      const ler = async () =>
        (
          await banco.pool.query(
            `select l.id,l.saldo,l.fornecedor_id,l.touro_id,t.animal_id,m.id as entrada,m.variacao,m.autor_id from lotes l join touros t on t.id=l.touro_id join movimentos m on m.lote_id=l.id`,
          )
        ).rows;
      const antes = await ler();
      assert.equal(antes.length, 1);
      await assert.rejects(migrar(banco, { copias }), recusa(/Faça uma cópia antes/));
      // A cópia de outro banco, com outra estrutura, não serve.
      await copiar(daApi, copias);
      await assert.rejects(migrar(banco, { copias }), recusa(/outra estrutura/));
      await new Promise((r) => setTimeout(r, 1100));
      await copiar({ url, arquivos }, copias);
      const [a, b] = await Promise.all([migrar(banco, { copias }), migrar(banco, { copias })]);
      assert.deepEqual([...a, ...b], [ultima.tag]);
      assert.deepEqual(await ler(), antes);
      assert.deepEqual((await banco.pool.query('select ativo,saldo from lotes')).rows, [
        { ativo: true, saldo: 7 },
      ]);
      assert.deepEqual((await situacaoDoEsquema(banco.pool)).pendentes, []);
      assert.deepEqual(await migrar(banco, { copias: join(raiz, 'inexistente') }), []);
    } finally {
      await banco.pool.end();
    }
  });
});
test('a API funciona com o papel mínimo, que não altera estrutura nem trilha', async () => {
  const papel = 'rebanho_ci_' + randomUUID().replaceAll('-', '').slice(0, 12);
  const senha = randomUUID();
  await controle.query(`create role ${papel} login password '${senha}'`);
  const url = new URL(process.env.DATABASE_URL!);
  try {
    await assert.rejects(concederAcesso(controle, 'x; drop table animais'), /inválido/);
    await concederAcesso(controle, papel);
    await concederAcesso(controle, papel);
    url.username = papel;
    url.password = senha;
    await comBanco(url.href, async (c) => {
      for (const comando of [
        "update auditoria set motivo = 'x'",
        'delete from auditoria',
        'update movimentos set variacao = 1',
        'delete from animais',
        'truncate sessoes',
        'create table intrusa (id int)',
        'alter table animais add column x int',
        'drop table animais',
        'delete from drizzle.__drizzle_migrations',
      ])
        await assert.rejects(c.query(comando), { code: '42501' }, comando);
    });
    await comAmbiente(url.href, api.base.arquivos, async () => {
      const app = await criarApp();
      try {
        assert.deepEqual((await situacaoDoEsquema(app.get(Banco).pool)).pendentes, []);
        await app.listen(0, '127.0.0.1');
        const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
        const { login, requisitar } = criarCliente(base, api.senha);
        const admin = await login('admin@example.test');
        const enviar = async (rota: string, corpo: object, status: number, metodo = 'POST') => {
          const r = await requisitar(rota, metodo, admin, corpo, { 'idempotency-key': randomUUID() });
          const texto = await r.text();
          assert.equal(r.status, status, rota + ' ' + texto);
          return texto ? JSON.parse(texto) : null;
        };
        // Um caminho de escrita de cada módulo.
        const ficha = await enviar('/animais', { brinco: 'P-1', sexo: 'F' }, 201);
        const corrigida = { nome: 'Nova', versao: 1, motivo: 'Teste' };
        await enviar('/animais/' + ficha.id, corrigida, 200, 'PATCH');
        await enviar(`/animais/${ficha.id}/lactacoes`, { inicio: '2026-02-01' }, 201);
        const leite = { data: '2026-02-02', litros: '10', origem: 'Caderno' };
        await enviar(`/animais/${ficha.id}/producoes`, leite, 201);
        await enviar('/tanque', leite, 201);
        const inseminacao = await enviar(
          '/inseminacoes',
          { matrizId: ficha.id, loteId: lote.id, origem: 'ATUAL', data: '2026-02-03' },
          201,
        );
        const cancelar = { motivo: 'Teste', doseUsada: false };
        await enviar(`/inseminacoes/${inseminacao.id}/cancelar`, cancelar, 200);
        await enviar('/partos', { maeId: ficha.id, data: '2026-02-04' }, 201);
        const entrada = { tipo: 'ENTRADA', quantidade: 1, motivo: 'Teste' };
        const movimento = await enviar(`/lotes/${lote.id}/movimentos`, entrada, 201);
        await enviar(`/movimentos/${movimento.id}/estornar`, { motivo: 'Teste' }, 201);
        await controle.query('update lotes set saldo = saldo + 1');
        await enviar(`/lotes/${lote.id}/conciliar`, { contagem: 5, motivo: 'Contagem' }, 201);
        await enviar(
          '/usuarios',
          { nome: 'Outra', email: 'outra@example.test', senha: randomUUID(), perfil: 'CONSULTA' },
          201,
        );
        await anexar(base, admin, ficha.id, pdf);
        const previa = await fetch(base + '/importacoes?arquivo=a.csv', {
          method: 'POST',
          headers: {
            'content-type': 'text/csv',
            origin: origem,
            cookie: admin.cookie,
            'x-csrf-token': admin.csrf,
          },
          body: 'brinco;nome;sexo;nascimento\nP-2;Importada;F;\n',
        });
        assert.equal(previa.status, 201);
        await enviar(`/importacoes/${(await previa.json()).id}/confirmar`, {}, 200);
        assert.equal((await requisitar('/relatorios/rebanho/csv', 'GET', admin)).status, 200);
        assert.equal((await requisitar('/auth/logout', 'POST', admin)).status, 204);
        assert.equal((await requisitar('/auth/eu', 'GET', admin)).status, 401);
      } finally {
        await app.close();
      }
    });
  } finally {
    await controle.query(`drop owned by ${papel}`);
    await controle.query(`drop role ${papel}`);
  }
});
