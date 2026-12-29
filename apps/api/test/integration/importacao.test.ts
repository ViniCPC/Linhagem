import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { count, eq, sql } from 'drizzle-orm';
import { origem } from '../../src/plataforma/config';
import { animais, auditoria, importacoes } from '../../src/plataforma/schema';
import { lerCsv } from '../../src/modulos/importacao/csv';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api;
before(async () => {
  api = await prepararApi();
});
after(() => api?.fechar());

async function subir(
  csv: string | Buffer,
  status = 201,
  quem: Credencial = api.admin,
  tipo = 'text/csv',
) {
  const r = await fetch(api.url + '/importacoes?arquivo=teste.csv', {
    method: 'POST',
    headers: { 'content-type': tipo, origin: origem, cookie: quem.cookie, 'x-csrf-token': quem.csrf },
    body: typeof csv === 'string' ? csv : new Uint8Array(csv),
  });
  const json = await r.json();
  assert.equal(r.status, status, JSON.stringify(json));
  return json;
}
const confirmar = (id: string, status = 200, quem = api.admin) =>
  api.enviar(`/importacoes/${id}/confirmar`, 'POST', undefined, status, quem);
const totalAnimais = async () =>
  (await api.base.banco.db.select({ total: count() }).from(animais))[0].total;
const cab = 'brinco;nome;sexo;nascimento\n';
const errosDe = (p: { linhas: { linha: number; erros: { campo: string }[] }[] }) =>
  p.linhas.flatMap((l) => l.erros.map((e) => [l.linha, e.campo]));

test('conflito bloqueia tudo, a correção confirma uma vez e repetir devolve o recibo', async () => {
  const ruim = await subir(await readFile('docs/exemplos/animais-com-conflito.csv'));
  assert.deepEqual([ruim.total, ruim.validas, ruim.comErro, ruim.situacao], [5, 3, 2, 'PREVIA']);
  assert.deepEqual(errosDe(ruim), [
    [2, 'brinco'],
    [4, 'brinco'],
  ]);
  assert.match(ruim.resumo, /^[0-9a-f]{64}$/);
  assert.ok(Date.parse(ruim.expiraEm) > Date.now());
  assert.equal((await confirmar(ruim.id, 409)).codigo, 'PREVIA_COM_ERROS');
  assert.equal(await totalAnimais(), 0);

  const boa = await subir(await readFile('docs/exemplos/animais-corrigido.csv'));
  assert.equal(boa.comErro, 0);
  assert.equal(await totalAnimais(), 0);
  const recibos = await Promise.all([confirmar(boa.id), confirmar(boa.id), confirmar(boa.id)]);
  assert.equal(recibos[0].situacao, 'CONFIRMADA');
  assert.deepEqual(recibos[1], recibos[0]);
  assert.deepEqual(recibos[2], recibos[0]);
  assert.deepEqual(await confirmar(boa.id), recibos[0]);
  assert.equal(await totalAnimais(), 5);
  const flor = recibos[0].linhas[3];
  const ficha = await api.enviar('/animais/' + flor.animalId, 'GET', undefined, 200);
  assert.deepEqual([ficha.brinco, ficha.nome, ficha.sexo], ['0061', 'Flor; do campo', 'F']);
  const vazia = await api.enviar('/animais/' + recibos[0].linhas[4].animalId, 'GET', undefined, 200);
  assert.deepEqual([vazia.nome, vazia.sexo, vazia.nascimento, vazia.raca], [null, null, null, null]);
  const registros = await api.base.banco.db
    .select()
    .from(auditoria)
    .where(eq(auditoria.entidade, 'importacoes'));
  assert.equal(registros.length, 1);
  // O mesmo arquivo, enviado de novo, encontra os brincos já cadastrados.
  assert.equal((await subir(await readFile('docs/exemplos/animais-corrigido.csv'))).comErro, 5);
});
test('aponta linha e campo com as mesmas regras do cadastro', async () => {
  const p = await subir(
    '\ufeff' +
      'BRINCO; nome ;sexo;nascimento;raca\r\n' +
      ' e1 ;"com\r\nquebra; e ""aspas""";f;;holandesa\r\n' +
      '\r\n' +
      ';Sem brinco;F;;\r\n' +
      'e2;;X;31/12/2020;ZEBU\r\n' +
      'e3;;;2999-01-01;\r\n' +
      'E1;;;;\r\n' +
      'e4;a\r\n' +
      ';;;;\r\n',
  );
  assert.deepEqual(
    p.linhas.map((l: { linha: number }) => l.linha),
    [2, 5, 6, 7, 8, 9],
  );
  const campos = (n: number) =>
    p.linhas
      .find((l: { linha: number }) => l.linha === n)
      .erros.map((e: { campo: string }) => e.campo)
      .sort();
  assert.deepEqual(campos(2), ['brinco']);
  assert.deepEqual(campos(5), ['brinco']);
  assert.deepEqual(campos(6), ['nascimento', 'raca', 'sexo']);
  assert.deepEqual(campos(7), ['nascimento']);
  assert.deepEqual(campos(8), ['brinco']);
  assert.deepEqual(campos(9), ['linha']);
  assert.equal(p.linhas[0].valores.brinco, 'E1');
  assert.match(p.linhas[0].valores.nome, /quebra; e "aspas"/);
});
test('recusa arquivo inválido, grande ou fora do formato', async () => {
  const antes = await api.base.banco.db.select({ n: count() }).from(importacoes);
  for (const csv of [
    '',
    cab,
    'brinco,nome,sexo,nascimento\n1,a,F,\n',
    'brinco;nome;sexo;nascimento;peso\n1;a;F;;3\n',
    'brinco;brinco;nome;sexo;nascimento\n1;1;a;F;\n',
    cab + '1;"aberta;F;\n',
    cab + '1;a\0;F;\n',
    Buffer.from(cab + '1;Ação;F;\n', 'latin1'),
    cab + Array.from({ length: 1001 }, (_, i) => `L${i};;;`).join('\n'),
  ])
    assert.equal((await subir(csv, 400)).codigo, 'ARQUIVO_INVALIDO');
  await subir(cab + '1;a;F;\n', 400, api.admin, 'text/plain');
  assert.equal((await subir(cab + 'x'.repeat(300 * 1024), 413)).codigo, 'CORPO_GRANDE');
  assert.deepEqual(await api.base.banco.db.select({ n: count() }).from(importacoes), antes);
});
test('somente o ADMIN que enviou consulta e confirma, dentro da validade', async () => {
  await subir(cab + 'P1;;;\n', 403, api.operador);
  await subir(cab + 'P1;;;\n', 403, api.consulta);
  const p = await subir(cab + 'P1;;;\n');
  const outro = await api.conta('SEGUNDO', 'ADMIN');
  await confirmar(p.id, 404, outro);
  await api.enviar('/importacoes/' + p.id, 'GET', undefined, 404, outro);
  await api.enviar('/importacoes/' + p.id, 'GET', undefined, 403, api.operador);
  await api.base.banco.db
    .update(importacoes)
    .set({ expiraEm: sql`now()-interval '1 second'` })
    .where(eq(importacoes.id, p.id));
  assert.equal((await confirmar(p.id, 409)).codigo, 'PREVIA_EXPIRADA');
  assert.equal((await api.enviar('/importacoes/' + p.id, 'GET', undefined, 200)).situacao, 'EXPIRADA');
});
test('mudança no rebanho depois da prévia cancela a carga inteira', async () => {
  const p = await subir(cab + 'M1;;;\nM2;;;\n');
  await api.criar({ brinco: 'm2' });
  const antes = await totalAnimais();
  assert.equal((await confirmar(p.id, 409)).codigo, 'REBANHO_ALTERADO');
  assert.equal(await totalAnimais(), antes);
  // Prévias diferentes com os mesmos brincos em ordens opostas.
  const ids = Array.from({ length: 300 }, (_, i) => `K${i};;;`);
  const [x, y] = [await subir(cab + ids.join('\n')), await subir(cab + ids.reverse().join('\n'))];
  const r = await Promise.all(
    [x, y].map((i) => api.requisitar(`/importacoes/${i.id}/confirmar`, 'POST', api.admin)),
  );
  assert.deepEqual(r.map((i) => i.status).sort(), [200, 409]);
  assert.equal(await totalAnimais(), antes + 300);
});
test('o modelo baixado é aceito pela prévia e exige ADMIN', async () => {
  const r = await api.requisitar('/importacoes/modelo', 'GET', api.admin);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type')!, /text\/csv/);
  assert.match(r.headers.get('content-disposition')!, /modelo-animais\.csv/);
  assert.equal(lerCsv(Buffer.from(await r.arrayBuffer()))[0].valores.brinco, '0047');
  assert.equal((await api.requisitar('/importacoes/modelo', 'GET', api.operador)).status, 403);
});
