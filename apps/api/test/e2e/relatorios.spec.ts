import { expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { readdir } from 'node:fs/promises';
import * as armazenamento from '../../src/modulos/documentos/armazenamento';
import * as tempo from '../../src/plataforma/tempo';
import { animais, auditoria, documentos } from '../../src/plataforma/schema';
import { amostras, digest } from '../fixtures/amostras';
import { admin, base, campo, cartoes, escrever, ficha, leitura, ler } from '../helpers/suporte';
const limiteDocumento = armazenamento.limiteArquivo;
const nova = async (brinco = '0047'): Promise<string> =>
  (await escrever('/animais', campo, { ...ficha, brinco }).expect(201)).body.id;
async function lote() {
  const touroId = (
    await escrever('/touros', admin, { central: 'Central A', codigo: 'T1', nome: 'Raio' }).expect(201)
  ).body.id;
  const fornecedorId = (await escrever('/fornecedores', campo, { nome: 'Amostra' }).expect(201)).body.id;
  return (
    await escrever('/lotes', campo, {
      touroId,
      fornecedorId,
      codigo: 'L1',
      localizacao: 'A',
      custoSituacao: 'DESCONHECIDO',
    }).expect(201)
  ).body.id as string;
}
const enviar = (vinculo: string, nome: string, dados: Buffer) =>
  escrever('/documentos?nome=' + encodeURIComponent(nome) + '&' + vinculo, campo, dados).set(
    'Content-Type',
    'application/octet-stream',
  );
async function conferir(id: string, original: Buffer, tipo: string) {
  const r = await ler('/documentos/' + id + '/arquivo', admin)
    .buffer(true)
    .parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (b) => partes.push(b));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    })
    .expect(200);
  expect(r.headers['content-type']).toContain(tipo);
  expect(digest(r.body)).toBe(digest(original));
}
test('S7-01 P0 | PDF, JPEG, PNG e respectivos vínculos e resumos', async () => {
  const animalId = await nova(),
    loteId = await lote();
  for (const a of await amostras()) {
    const v: Record<string, string> = a.tipo === 'image/png' ? { loteId } : { animalId };
    const { body } = await enviar(new URLSearchParams(v).toString(), a.nome, a.bytes).expect(201);
    expect(body).toMatchObject({ ...v, nome: a.nome, tipo: a.tipo, sha256: digest(a.bytes) });
    await conferir(body.id, a.bytes, a.tipo);
  }
  expect((await ler('/documentos?animalId=' + animalId, campo)).body.total).toBe(2);
  expect((await ler('/documentos?loteId=' + loteId, campo)).body.total).toBe(1);
});
test('S7-02 e S7-04 P0 | PDF falso e vínculos inválidos não produzem documentos', async () => {
  const [pdf] = await amostras(),
    v = 'animalId=' + (await nova());
  const antes = await readdir(base.arquivos);
  await enviar(v, pdf.nome, Buffer.from('texto simples')).expect(400);
  await enviar(v, 'falso.png', pdf.bytes).expect(400);
  await enviar('', pdf.nome, pdf.bytes).expect(400);
  await enviar(v + '&loteId=' + (await lote()), pdf.nome, pdf.bytes).expect(400);
  await enviar('loteId=' + randomUUID(), pdf.nome, pdf.bytes).expect(404);
  expect(await base.banco.db.$count(documentos)).toBe(0);
  expect(await readdir(base.arquivos)).toEqual(antes);
});
test('S7-03 P1 | limite exato de 10 MiB e um byte a mais', async () => {
  const [pdf] = await amostras(),
    v = 'animalId=' + (await nova());
  // Manter a tabela de referências e o marcador final nas posições válidas.
  const fim = pdf.bytes.lastIndexOf('startxref');
  expect(fim).toBeGreaterThan(0);
  const cheio = Buffer.concat([
    pdf.bytes.subarray(0, fim),
    Buffer.alloc(limiteDocumento - pdf.bytes.length, 32),
    pdf.bytes.subarray(fim),
  ]);
  await enviar(v, pdf.nome, cheio).expect(201);
  await enviar(v, pdf.nome, Buffer.concat([cheio, Buffer.from(' ')])).expect(413);
  expect(await base.banco.db.$count(documentos)).toBe(1);
});
test('S7-05 P0 | CONSULTA não recebe lista nem conteúdo pelo UUID', async () => {
  const [pdf] = await amostras(),
    v = 'animalId=' + (await nova());
  const { body } = await enviar(v, pdf.nome, pdf.bytes).expect(201);
  for (const rota of ['/documentos?' + v, '/documentos/' + body.id + '/arquivo']) {
    const r = await ler(rota, leitura).expect(403);
    expect(r.text).not.toContain(pdf.nome);
    expect(r.text).not.toContain(body.sha256);
    await ler(rota).expect(401);
  }
});
test('S7-06 P0 | falha no armazenamento, nenhuma publicação e nova tentativa', async () => {
  const [pdf] = await amostras(),
    v = 'animalId=' + (await nova());
  const receber = armazenamento.receber;
  jest.spyOn(armazenamento, 'receber').mockImplementationOnce(async (...args) => {
    const arquivo = await receber(...args);
    return {
      ...arquivo,
      guardar: async () => {
        throw new Error('Disco cheio');
      },
    };
  });
  await enviar(v, pdf.nome, pdf.bytes).expect(500);
  expect((await ler('/documentos?' + v, campo)).body.total).toBe(0);
  await enviar(v, pdf.nome, pdf.bytes).expect(201);
  expect(await base.banco.db.$count(documentos)).toBe(1);
});
test('S7-07 P1 | nomes idênticos preservam conteúdos independentes', async () => {
  const [pdf] = await amostras(),
    v = 'animalId=' + (await nova());
  const outro = Buffer.concat([pdf.bytes, Buffer.from('\n')]);
  const a = await enviar(v, pdf.nome, pdf.bytes).expect(201),
    b = await enviar(v, pdf.nome, outro).expect(201);
  expect(a.body.id).not.toBe(b.body.id);
  await conferir(a.body.id, pdf.bytes, pdf.tipo);
  await conferir(b.body.id, outro, pdf.tipo);
});
test('S7-09 e S7-10 P0 | cartões correspondem a ativos, documentadas e pendentes', async () => {
  jest.spyOn(tempo, 'dataNaFazenda').mockReturnValue('2026-01-15');
  const ids = await Promise.all(['0047', '0052', '0060', '0061'].map(nova));
  await lote();
  await escrever('/animais/' + ids[3] + '/arquivar', admin, { motivo: 'Venda', versao: 1 }).expect(200);
  for (const id of ids.slice(0, 2))
    await escrever('/animais/' + id + '/lactacoes', campo, { inicio: '2026-01-01' }).expect(201);
  await escrever('/animais/' + ids[2] + '/lactacao-pendente', campo, {
    data: '2026-01-02',
    fonte: 'Caderno',
  }).expect(201);
  const painel = (await ler('/painel', leitura).expect(200)).body;
  expect(cartoes(painel)).toMatchObject({ ATIVOS: 3, EM_LACTACAO: 2, LACTACAO_PENDENTE: 1 });
  for (const [filtro, esperado] of [
    ['', ids.slice(0, 3)],
    ['DOCUMENTADA', ids.slice(0, 2)],
    ['PENDENTE', [ids[2]]],
  ] as const) {
    const r = await ler('/animais' + (filtro ? '?lactacao=' + filtro : ''), leitura).expect(200);
    expect(r.body.itens.map((x: { id: string }) => x.id)).toEqual(esperado);
  }
});
test('S7-12 e S8-09 | limites civis em São Paulo e filtros administrativos', async () => {
  const amostra = { entidade: 'ensaio', entidadeId: randomUUID(), autorId: campo.id, motivo: 'Fuso' };
  const instantes = [
    '2026-01-10T02:59:59.999Z',
    '2026-01-10T03:00:00Z',
    '2026-01-12T02:59:59.999Z',
    '2026-01-12T03:00:00Z',
  ];
  const linhas = instantes.map((v, i) => ({ ...amostra, acao: String(i), instante: new Date(v) }));
  await base.banco.db
    .insert(auditoria)
    .values([...linhas, { ...linhas[1], autorId: admin.id }, { ...linhas[1], entidade: 'outra' }]);
  const rota = '/auditoria?de=2026-01-10&ate=2026-01-11&entidade=ensaio&autorId=' + campo.id;
  await ler(rota, campo).expect(403);
  const { body } = await ler(rota, admin).expect(200);
  expect(body.itens.map((i: { acao: string }) => i.acao)).toEqual(['2', '1']);
});
test('S7-13 e S7-15 P0 | 31 fichas filtradas, segurança da célula e auditoria', async () => {
  const nome = '=SOMA(1;2) "São José"';
  await base.banco.db.insert(animais).values(
    Array.from({ length: 32 }, (_, i) => ({
      brinco: 'A' + String(i).padStart(3, '0'),
      nome: i === 0 ? nome : 'José',
      arquivado: i === 31,
    })),
  );
  const filtros = '?busca=josé&pagina=1&limite=25';
  expect((await ler('/animais' + filtros, admin)).body.itens).toHaveLength(25);
  const r = await ler('/relatorios/rebanho/csv' + filtros, admin).expect(200);
  const linhas: string[][] = parse(r.text, { delimiter: ';', bom: true });
  expect(linhas).toHaveLength(32);
  expect(new Set(linhas.slice(1).map((l) => l[0])).size).toBe(31);
  expect(linhas[1][1]).toBe("'" + nome);
  expect(linhas.flat()).not.toContain('A031');
  const audit = await ler('/auditoria?entidade=relatorios&autorId=' + admin.id, admin).expect(200);
  expect(audit.body.itens).toMatchObject([{ acao: 'EXPORTACAO', detalhes: { linhas: 31 } }]);
});
test('S7-14 P0 | exportação limitada a ADMIN e tipo conhecido', async () => {
  await ler('/relatorios/rebanho/csv', campo).expect(403);
  await ler('/relatorios/usuarios/csv', admin).expect(404);
});
