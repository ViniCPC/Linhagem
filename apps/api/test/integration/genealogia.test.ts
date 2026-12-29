import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { animais } from '../../src/plataforma/schema';
import { prepararApi, type Api } from '../helpers/api';

let api: Api;
before(async () => {
  api = await prepararApi();
});
after(() => api?.fechar());

let numero = 0;
const novo = (dados: object = {}) => api.criar({ brinco: 'G' + ++numero, ...dados });
const filiar = (id: string, dados: object, status = 200) =>
  api.enviar(
    `/animais/${id}/filiacao`,
    'PUT',
    { paiId: null, maeId: null, fonte: 'Caderno da fazenda', versao: 1, ...dados },
    status,
  );
const ancestrais = (id: string) =>
  api.enviar(`/animais/${id}/ancestrais`, 'GET', undefined, 200, api.consulta);

test('aceita só a mãe, guarda fonte e data e mostra duas gerações', async () => {
  const [avo, bisavo, mae, filha] = [
    await novo({ sexo: 'F' }),
    await novo({ sexo: 'M' }),
    await novo({ sexo: 'F', nome: 'Mimosa' }),
    await novo({ sexo: 'F' }),
  ];
  await filiar(avo.id, { paiId: bisavo.id });
  await filiar(mae.id, { maeId: avo.id });
  const r = await filiar(filha.id, { maeId: mae.id });
  assert.deepEqual(
    [r.maeId, r.paiId, r.filiacaoFonte, r.versao],
    [mae.id, null, 'Caderno da fazenda', 2],
  );
  assert.ok(Date.parse(r.filiacaoEm));
  const a = await ancestrais(filha.id);
  assert.equal(a.pai, null);
  assert.equal(a.mae.nome, 'Mimosa');
  assert.equal(a.mae.pai, null);
  assert.equal(a.mae.mae.id, avo.id);
  assert.ok(!('pai' in a.mae.mae));
  const h = await api.enviar(`/animais/${filha.id}/historico`, 'GET', undefined, 200);
  assert.deepEqual([h.itens[0].acao, h.itens[0].motivo], ['FILIACAO', 'Caderno da fazenda']);
  assert.deepEqual(h.itens[0].detalhes.pais, { pai: null, mae: mae.brinco + ' · Mimosa' });
  // Remover o vínculo volta para desconhecido.
  const limpa = await filiar(filha.id, { versao: 2, fonte: 'Registro trocado' });
  assert.deepEqual([limpa.maeId, limpa.filiacaoFonte, limpa.filiacaoEm], [null, null, null]);
  assert.equal((await ancestrais(filha.id)).mae, null);
});
test('recusa ciclos com três e mais gerações', async () => {
  const [a, b, c, d] = [await novo(), await novo(), await novo(), await novo()];
  await filiar(b.id, { maeId: a.id });
  await filiar(c.id, { maeId: b.id });
  assert.equal((await filiar(a.id, { maeId: c.id }, 409)).codigo, 'CICLO_GENEALOGICO');
  assert.equal((await filiar(a.id, { maeId: b.id }, 409)).codigo, 'CICLO_GENEALOGICO');
  await filiar(d.id, { paiId: c.id });
  assert.equal((await filiar(a.id, { paiId: d.id }, 409)).codigo, 'CICLO_GENEALOGICO');
  const ficha = await api.enviar('/animais/' + a.id, 'GET', undefined, 200);
  assert.deepEqual([ficha.maeId, ficha.paiId, ficha.versao], [null, null, 1]);
});
test('duas edições simultâneas não fecham um ciclo', async () => {
  for (let i = 0; i < 5; i++) {
    const [a, b] = [await novo(), await novo()];
    const r = await Promise.all(
      [
        [a, b],
        [b, a],
      ].map(([x, y]) =>
        api.requisitar(`/animais/${x.id}/filiacao`, 'PUT', api.admin, {
          paiId: null,
          maeId: y.id,
          fonte: 'Teste',
          versao: 1,
        }),
      ),
    );
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  }
});
test('recusa o próprio animal, referências iguais, ausentes e versão antiga', async () => {
  const [a, b] = [await novo(), await novo()];
  assert.equal((await filiar(a.id, { paiId: a.id }, 400)).campo, 'paiId');
  assert.equal((await filiar(a.id, { maeId: a.id }, 400)).campo, 'maeId');
  assert.equal((await filiar(a.id, { paiId: b.id, maeId: b.id }, 400)).codigo, 'PAIS_IGUAIS');
  assert.equal((await filiar(a.id, { maeId: randomUUID() }, 400)).campo, 'maeId');
  assert.equal((await filiar(a.id, { maeId: undefined }, 400)).campo, 'maeId');
  assert.equal((await filiar(a.id, { maeId: b.id, fonte: ' ' }, 400)).campo, 'fonte');
  assert.equal((await filiar(a.id, { maeId: b.id, versao: 9 }, 409)).codigo, 'VERSAO_DESATUALIZADA');
  const corpo = { paiId: null, maeId: b.id, fonte: 'Teste', versao: 1 };
  await api.enviar(`/animais/${a.id}/filiacao`, 'PUT', corpo, 403, api.operador);
  await api.enviar(`/animais/${a.id}/filiacao`, 'PUT', corpo, 403, api.consulta);
  await assert.rejects(
    api.base.banco.db
      .insert(animais)
      .values({ brinco: 'X1', paiId: b.id, maeId: b.id, filiacaoFonte: 'x', filiacaoEm: new Date() }),
  );
});
test('sexo e nascimento conhecidos não contradizem a filiação', async () => {
  const mae = await novo({ sexo: 'F', nascimento: '2020-01-01' });
  const cria = await novo({ nascimento: '2023-05-01' });
  assert.equal((await filiar(cria.id, { paiId: mae.id }, 409)).codigo, 'FILIACAO_INCOERENTE');
  await filiar(mae.id, { maeId: cria.id }, 409);
  await filiar(cria.id, { maeId: mae.id });
  const corrigir = (id: string, dados: object, versao: number, status: number) =>
    api.enviar('/animais/' + id, 'PATCH', { ...dados, versao, motivo: 'Teste' }, status);
  await corrigir(mae.id, { sexo: 'M' }, 1, 409);
  await corrigir(mae.id, { nascimento: '2024-01-01' }, 1, 409);
  await corrigir(cria.id, { nascimento: '2019-01-01' }, 2, 409);
  await corrigir(mae.id, { sexo: null, nascimento: null }, 1, 200);
  await filiar((await novo()).id, { paiId: mae.id }, 409);
  // A mãe arquivada continua vinculada.
  await api.enviar(`/animais/${mae.id}/arquivar`, 'POST', { versao: 2, motivo: 'Venda' }, 200);
  assert.equal((await ancestrais(cria.id)).mae.arquivado, true);
  const todos = await api.enviar(`/animais?situacao=todos&busca=${mae.brinco}`, 'GET', undefined, 200);
  assert.ok(todos.itens.some((x: { id: string }) => x.id === mae.id));
});
