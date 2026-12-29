import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { count, eq, sql } from 'drizzle-orm';
import { origem } from '../../src/plataforma/config';
import { auditoria, documentos } from '../../src/plataforma/schema';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

const pdf = (texto = 'Laudo fictício') => Buffer.from(`%PDF-1.4\n% ${texto}\n%%EOF\n`);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
let api: Api, animal: { id: string };
before(async () => {
  api = await prepararApi();
  animal = await api.criar({ brinco: '0007', nome: 'Aurora', sexo: 'F' });
});
after(() => api?.fechar());

const cabecalhos = (quem: Credencial, tipo = 'application/octet-stream') => ({
  'content-type': tipo,
  origin: origem,
  cookie: quem.cookie,
  'x-csrf-token': quem.csrf,
});
async function enviar(
  nome: string,
  conteudo: Buffer,
  status = 201,
  { vinculo = { animalId: animal.id } as Record<string, string>, quem = api.operador, tipo = '' } = {},
) {
  const r = await fetch(`${api.url}/documentos?${new URLSearchParams({ ...vinculo, nome })}`, {
    method: 'POST',
    headers: cabecalhos(quem, tipo || undefined),
    body: new Uint8Array(conteudo),
  });
  const json = await r.json();
  assert.equal(r.status, status, JSON.stringify(json));
  return json;
}
const baixar = (id: string, quem?: Credencial) =>
  api.requisitar(`/documentos/${id}/arquivo`, 'GET', quem);
const guardados = async () =>
  (await readdir(api.base.arquivos)).filter((nome) => nome !== 'recebendo').sort();
const recebendo = () => readdir(join(api.base.arquivos, 'recebendo'));
const registros = async () => (await api.base.banco.db.select({ n: count() }).from(documentos))[0].n;

test('PDF, JPEG e PNG são guardados com chave aleatória e devolvidos sem alteração', async () => {
  const casos = [
    ['Laudo nº 1; "final".pdf', pdf(), 'application/pdf'],
    ['foto.JPG', jpeg, 'image/jpeg'],
    ['foto.jpeg', Buffer.concat([jpeg, Buffer.from([9])]), 'image/jpeg'],
    ['registro.png', png, 'image/png'],
  ] as const;
  for (const [nome, conteudo, tipo] of casos) {
    const novo = await enviar(nome, conteudo);
    assert.equal(novo.nome, nome);
    assert.equal(novo.tipo, tipo);
    assert.equal(novo.tamanho, conteudo.length);
    assert.ok(!('chave' in novo));
    const r = await baixar(novo.id, api.operador);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), tipo);
    assert.match(r.headers.get('content-disposition')!, /^attachment;/);
    assert.ok(
      r.headers.get('content-disposition')!.includes(encodeURIComponent(nome).slice(0, 5)) ||
        r.headers.get('content-disposition')!.includes(nome),
    );
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(r.headers.get('content-security-policy')!, /sandbox/);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), conteudo);
  }
  const lista = await api.enviar(
    '/documentos?animalId=' + animal.id,
    'GET',
    undefined,
    200,
    api.operador,
  );
  assert.equal(lista.total, 4);
  assert.deepEqual([lista.pagina, lista.limite], [1, 25]);
  assert.equal(lista.itens[0].nome, 'registro.png');
  assert.equal(lista.itens[0].autor, 'OPERADOR');
  assert.ok(!JSON.stringify(lista).includes('chave'));
  const nomes = await guardados();
  assert.equal(nomes.length, 4);
  for (const nome of nomes) assert.match(nome, /^[0-9a-f]{64}$/);
  assert.deepEqual(await recebendo(), []);
  const [{ n }] = await api.base.banco.db
    .select({ n: count() })
    .from(auditoria)
    .where(eq(auditoria.entidade, 'documentos'));
  assert.equal(n, 4);
});

test('anexo disfarçado, vazio ou de outro formato é recusado sem deixar rastro', async () => {
  const antes = [await registros(), await guardados()];
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  const casos: [string, Buffer, string][] = [
    ['laudo.pdf', html, 'CONTEUDO_DIVERGENTE'],
    ['laudo.pdf', png, 'CONTEUDO_DIVERGENTE'],
    ['foto.png', pdf(), 'CONTEUDO_DIVERGENTE'],
    ['foto.jpg', png, 'CONTEUDO_DIVERGENTE'],
    ['curto.png', png.subarray(0, 4), 'CONTEUDO_DIVERGENTE'],
    ['laudo.pdf', Buffer.alloc(0), 'ARQUIVO_VAZIO'],
    ['laudo.pdf.exe', pdf(), 'FORMATO_RECUSADO'],
    ['desenho.svg', html, 'FORMATO_RECUSADO'],
    ['sem-extensao', pdf(), 'FORMATO_RECUSADO'],
    ['x.constructor', pdf(), 'FORMATO_RECUSADO'],
  ];
  for (const [nome, conteudo, codigo] of casos) {
    const erro = await enviar(nome, conteudo, 400);
    assert.equal(erro.codigo, codigo, nome);
    assert.equal(erro.campo, 'arquivo');
  }
  assert.equal((await enviar('laudo.pdf', pdf(), 415, { tipo: 'text/plain' })).codigo, 'TIPO_RECUSADO');
  assert.equal((await enviar('laudo.pdf', pdf(), 415, { tipo: 'text/html' })).codigo, 'TIPO_RECUSADO');
  assert.deepEqual([await registros(), await guardados()], antes);
  assert.deepEqual(await recebendo(), []);
});

test('o limite de tamanho vale com e sem tamanho declarado', async () => {
  const limite = 10 * 1024 * 1024;
  const cheio = Buffer.concat([pdf('no limite'), Buffer.alloc(limite)]).subarray(0, limite);
  assert.equal((await enviar('no-limite.pdf', cheio)).tamanho, limite);
  const grande = Buffer.concat([cheio, Buffer.from([1])]);
  assert.equal((await enviar('grande.pdf', grande, 413)).codigo, 'ARQUIVO_GRANDE');
  const url = new URL(
    `${api.url}/documentos?${new URLSearchParams({ animalId: animal.id, nome: 'g.pdf' })}`,
  );
  const status = await new Promise((ok, erro) => {
    const r = request(url, { method: 'POST', headers: cabecalhos(api.operador) }, (res) => {
      res.resume();
      res.on('end', () => ok(res.statusCode));
    });
    r.on('error', erro);
    // Sem content-length, o servidor só conhece o tamanho ao receber as partes.
    r.write(cheio);
    r.end(Buffer.alloc(1024));
  });
  assert.equal(status, 413);
  assert.deepEqual(await recebendo(), []);
});

test('perfil CONSULTA e visitante não acessam anexos, mesmo com o identificador', async () => {
  const { id } = await enviar('restrito.pdf', pdf('restrito'));
  for (const alvo of [id, randomUUID()]) {
    const r = await baixar(alvo, api.consulta);
    assert.equal(r.status, 403);
    assert.equal((await r.json()).codigo, 'SEM_PERMISSAO');
    assert.equal((await baixar(alvo)).status, 401);
  }
  await api.enviar('/documentos?animalId=' + animal.id, 'GET', undefined, 403, api.consulta);
  await enviar('novo.pdf', pdf('novo'), 403, { quem: api.consulta });
  await enviar('novo.pdf', pdf('novo'), 403, { quem: { ...api.operador, csrf: 'errado' } });
  assert.equal((await baixar(id, api.admin)).status, 200);
  assert.equal((await baixar(randomUUID(), api.admin)).status, 404);
  assert.equal((await baixar('..%2F..%2F.env', api.admin)).status, 400);
  const temporario = await api.conta('TEMPORARIO', 'OPERADOR');
  assert.equal((await baixar(id, temporario)).status, 200);
  const { itens } = await api.enviar('/usuarios', 'GET', undefined, 200);
  const conta = itens.find((u: { nome: string }) => u.nome === 'TEMPORARIO');
  await api.enviar(
    '/usuarios/' + conta.id,
    'PATCH',
    { perfil: 'CONSULTA', versao: conta.versao, motivo: 'Teste' },
    200,
  );
  assert.equal((await baixar(id, temporario)).status, 401);
});

test('o vínculo exige um animal ou um lote existente', async () => {
  for (const vinculo of [{}, { animalId: animal.id, loteId: randomUUID() }] as Record<string, string>[])
    assert.equal((await enviar('a.pdf', pdf(), 400, { vinculo })).codigo, 'VINCULO_INVALIDO');
  const ausente = { animalId: randomUUID() };
  assert.equal((await enviar('a.pdf', pdf(), 404, { vinculo: ausente })).codigo, 'ANIMAL_AUSENTE');
  await api.enviar('/documentos?loteId=' + randomUUID(), 'GET', undefined, 404);
  await api.enviar('/documentos', 'GET', undefined, 400);
  const fornecedor = await api.enviar('/fornecedores', 'POST', { nome: 'Central' }, 201);
  const touro = await api.enviar('/touros', 'POST', { nome: 'Trovão', central: 'A', codigo: '1' }, 201);
  const lote = await api.enviar(
    '/lotes',
    'POST',
    {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo: 'L1',
      localizacao: 'Botijão 1',
      custoSituacao: 'DESCONHECIDO',
    },
    201,
  );
  const vinculo = { loteId: lote.id };
  await enviar('nota.pdf', pdf('nota'), 201, { vinculo });
  const lista = await api.enviar('/documentos?loteId=' + lote.id, 'GET', undefined, 200);
  assert.equal(lista.total, 1);
  assert.equal(lista.itens[0].loteId, lote.id);
  // A ficha do touro aceita documento próprio, mesmo sendo de um animal externo.
  await enviar('nota.pdf', pdf('nota'), 201, { vinculo: { animalId: touro.animalId } });
});

test('reenviar o mesmo arquivo não duplica, inclusive em envios simultâneos', async () => {
  const ficha = await api.criar({ brinco: '0008' });
  const vinculo = { animalId: ficha.id };
  const antes = (await guardados()).length;
  const envios = await Promise.all(
    Array.from({ length: 4 }, () =>
      fetch(`${api.url}/documentos?${new URLSearchParams({ ...vinculo, nome: 'laudo.pdf' })}`, {
        method: 'POST',
        headers: cabecalhos(api.operador),
        body: new Uint8Array(pdf('repetido')),
      }).then((r) => r.status),
    ),
  );
  assert.deepEqual(envios.sort(), [201, 409, 409, 409]);
  const erro = await enviar('outro-nome.pdf', pdf('repetido'), 409, { vinculo });
  assert.equal(erro.codigo, 'DOCUMENTO_REPETIDO');
  assert.equal((await guardados()).length, antes + 1);
});

test('nome com pasta ou caractere de controle é reduzido ao nome do arquivo', async () => {
  const ficha = await api.criar({ brinco: '0009' });
  const vinculo = { animalId: ficha.id };
  const novo = await enviar('..\\..\\pasta/Exame\r\n – Á.pdf', pdf(), 201, { vinculo });
  assert.equal(novo.nome, 'Exame – Á.pdf');
  const r = await baixar(novo.id, api.operador);
  assert.match(
    r.headers.get('content-disposition')!,
    /filename\*=UTF-8''Exame%20%E2%80%93%20%C3%81\.pdf/,
  );
  await r.arrayBuffer();
  assert.equal((await enviar('pasta/', pdf(), 400, { vinculo })).campo, 'nome');
  assert.equal((await enviar('a'.repeat(200) + '.pdf', pdf(), 400, { vinculo })).campo, 'nome');
});

test('falha no banco remove o arquivo e envio interrompido não deixa registro', async () => {
  const { db } = api.base.banco;
  const antes = [await registros(), await guardados()];
  await db.execute(sql`create function recusar() returns trigger language plpgsql as
    $$ begin raise exception 'falha simulada'; end $$`);
  await db.execute(sql`create trigger falhar before insert on auditoria for each row
    when (new.entidade = 'documentos') execute function recusar()`);
  await enviar('falha.pdf', pdf('falha'), 500);
  await db.execute(sql`drop trigger falhar on auditoria`);
  assert.deepEqual([await registros(), await guardados()], antes);
  const url = new URL(
    `${api.url}/documentos?${new URLSearchParams({ animalId: animal.id, nome: 'i.pdf' })}`,
  );
  await new Promise<void>((ok) => {
    const r = request(url, {
      method: 'POST',
      headers: { ...cabecalhos(api.operador), 'content-length': '5000' },
    });
    r.on('error', () => ok());
    r.write(pdf('incompleto'));
    setTimeout(() => r.destroy(), 200);
  });
  for (let i = 0; i < 50 && (await recebendo()).length; i++) await esperar(50);
  assert.deepEqual(await recebendo(), []);
  assert.deepEqual([await registros(), await guardados()], antes);
  await enviar('falha.pdf', pdf('falha'));
});

test('arquivo ausente no disco gera erro claro, sem revelar o caminho', async () => {
  const novo = await enviar('perdido.pdf', pdf('perdido'));
  const [{ chave }] = await api.base.banco.db
    .select({ chave: documentos.chave })
    .from(documentos)
    .where(eq(documentos.id, novo.id));
  await rm(join(api.base.arquivos, chave));
  const r = await baixar(novo.id, api.operador);
  const corpo = await r.text();
  assert.equal(r.status, 503);
  assert.match(corpo, /ARQUIVO_INDISPONIVEL/);
  assert.ok(!corpo.includes(chave));
});
