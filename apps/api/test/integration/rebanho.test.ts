import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { carregarFichas, gerarFichas } from '../../src/cli/carga';
import { animais } from '../../src/plataforma/schema';
import { dataNaFazenda } from '../../src/plataforma/tempo';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let base: Api['base'], requisitar: Api['requisitar'], enviar: Api['enviar'], criar: Api['criar'];
let admin: Credencial, operador: Credencial, consulta: Credencial, fechar: Api['fechar'] | undefined;
before(async () => {
  ({ base, requisitar, enviar, criar, admin, operador, consulta, fechar } = await prepararApi());
});
after(() => fechar?.());
async function listar(filtro = '') {
  const r = await requisitar('/animais?' + filtro, 'GET', consulta);
  assert.equal(r.status, 200);
  return r.json();
}

// Primeiro teste do arquivo, pois a carga exige a base sem animais.
test('cargas de 10 e 200 fichas conferem navegação e totais', async () => {
  assert.equal(await carregarFichas(base.banco, 10), 10);
  assert.equal((await listar()).total, 10);
  await assert.rejects(carregarFichas(base.banco, 10), /sem animais/);
  await base.banco.db.delete(animais);
  assert.equal(await carregarFichas(base.banco, 200), 200);
  const fichas = gerarFichas(200),
    ativos = fichas.filter((f) => !f.arquivado).map((f) => f.brinco);
  const vistos: string[] = [];
  for (let pagina = 1; pagina <= 8; pagina++) {
    const r = await listar('pagina=' + pagina);
    assert.equal(r.total, 190);
    vistos.push(...r.itens.map((a: { brinco: string }) => a.brinco));
  }
  assert.deepEqual(vistos, ativos);
  assert.equal((await listar('situacao=arquivados')).total, 10);
  let soma = 0;
  for (const sexo of ['F', 'M', null]) {
    const { total } = await listar('sexo=' + (sexo ?? 'DESCONHECIDO'));
    assert.equal(total, fichas.filter((f) => !f.arquivado && f.sexo === sexo).length);
    soma += total;
  }
  assert.equal(soma, 190);
  assert.equal((await requisitar('/animais?sexo=X', 'GET', consulta)).status, 400);
});
test('brinco preserva zeros e permanece exclusivo depois de arquivar', async () => {
  const dados = { nome: 'Mimosa', sexo: 'F', raca: 'HOLANDESA', nascimento: null };
  const animal = await criar({ brinco: ' 0047 ', ...dados });
  assert.deepEqual(
    { ...animal, id: undefined },
    {
      ...dados,
      brinco: '0047',
      origem: 'REBANHO',
      arquivado: false,
      versao: 1,
      id: undefined,
      paiId: null,
      maeId: null,
      filiacaoFonte: null,
      filiacaoEm: null,
    },
  );
  assert.equal((await criar({ brinco: ' 0047 ' }, 409)).codigo, 'BRINCO_EM_USO');
  await criar({ brinco: '47' });
  await criar({ brinco: 'ab-1' });
  await criar({ brinco: 'AB-1' }, 409);
  assert.equal((await listar('busca=0047')).total, 1);
  const rota = '/animais/' + animal.id;
  await enviar(rota + '/arquivar', 'POST', { versao: 1, motivo: 'Venda' }, 200);
  await criar({ brinco: '0047' }, 409);
  assert.equal((await listar('busca=0047')).total, 0);
  assert.equal((await listar('busca=0047&situacao=arquivados')).itens[0].id, animal.id);
  const simultaneas = await Promise.all(
    [1, 2, 3].map(() => requisitar('/animais', 'POST', operador, { brinco: '0099' })),
  );
  assert.deepEqual(simultaneas.map((r) => r.status).sort(), [201, 409, 409]);
});
test('nascimento aceita hoje e lacuna, mas recusa futuro, data inexistente e origem', async () => {
  assert.equal(dataNaFazenda(new Date('2026-01-01T02:00:00Z')), '2025-12-31');
  const amanha = dataNaFazenda(new Date(Date.now() + 86400000));
  assert.equal((await criar({ brinco: 'N1', nascimento: amanha }, 400)).campo, 'nascimento');
  assert.equal((await criar({ brinco: 'N1', nascimento: '2025-02-30' }, 400)).campo, 'nascimento');
  assert.equal((await criar({ brinco: 'N1', sexo: 'X' }, 400)).campo, 'sexo');
  assert.equal((await criar({ brinco: 'N1', origem: 'EXTERNO' }, 400)).campo, 'origem');
  const a = await criar({ brinco: 'N1', nascimento: dataNaFazenda() });
  await enviar('/animais/' + a.id, 'PATCH', { nascimento: amanha, versao: 1, motivo: 'Teste' }, 400);
  const b = await criar({ brinco: 'N2' });
  assert.deepEqual([b.nascimento, b.sexo, b.nome, b.raca], [null, null, null, null]);
});
test('correção altera só os campos enviados e recusa a versão antiga', async () => {
  const a = await criar({ brinco: 'C1', nome: 'Aurora', sexo: 'F' });
  const rota = '/animais/' + a.id,
    motivo = 'Conferência';
  const vazia = await enviar(rota, 'PATCH', { versao: 1, motivo }, 400);
  assert.equal(vazia.codigo, 'ALTERACAO_VAZIA');
  await enviar(rota, 'PATCH', { brinco: null, versao: 1, motivo }, 400);
  await enviar(rota, 'PATCH', { arquivado: true, versao: 1, motivo }, 400);
  await enviar(rota, 'PATCH', { brinco: '0099', versao: 1, motivo }, 409);
  const respostas = await Promise.all(
    ['Um', 'Dois'].map((nome) => requisitar(rota, 'PATCH', admin, { nome, versao: 1, motivo })),
  );
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  const conflito = await respostas.find((r) => r.status === 409)!.json();
  assert.equal(conflito.codigo, 'VERSAO_DESATUALIZADA');
  const novo = await enviar(rota, 'PATCH', { brinco: 'c2', sexo: null, versao: 2, motivo }, 200);
  assert.deepEqual([novo.id, novo.brinco, novo.sexo, novo.versao], [a.id, 'C2', null, 3]);
  assert.ok(['Um', 'Dois'].includes(novo.nome));
  const h = await (await requisitar(rota + '/historico', 'GET', consulta)).json();
  assert.equal(h.total, 3);
  assert.equal(h.itens[0].detalhes.antes.brinco, 'C1');
});
test('arquivar e reativar exigem ADMIN, versão e conferência do brinco', async () => {
  const a = await criar({ brinco: 'R1' });
  const rota = '/animais/' + a.id;
  for (const acao of ['/arquivar', '/reativar'])
    for (const quem of [operador, consulta])
      await enviar(rota + acao, 'POST', { versao: 1, motivo: 'Teste', brinco: 'R1' }, 403, quem);
  await enviar(rota + '/reativar', 'POST', { versao: 1, motivo: 'Teste', brinco: 'R1' }, 409);
  await enviar(rota + '/arquivar', 'POST', { versao: 1 }, 400);
  const arquivada = await enviar(rota + '/arquivar', 'POST', { versao: 1, motivo: 'Saída' }, 200);
  assert.deepEqual([arquivada.arquivado, arquivada.versao], [true, 2]);
  await enviar(rota + '/arquivar', 'POST', { versao: 1, motivo: 'Teste' }, 409);
  await enviar(rota + '/arquivar', 'POST', { versao: 2, motivo: 'Teste' }, 409);
  const outro = { versao: 2, motivo: 'Retorno', brinco: 'R9' };
  assert.equal((await enviar(rota + '/reativar', 'POST', outro, 409)).codigo, 'BRINCO_DIVERGENTE');
  const ativa = await enviar(rota + '/reativar', 'POST', { ...outro, brinco: ' r1 ' }, 200);
  assert.deepEqual([ativa.arquivado, ativa.versao, ativa.id], [false, 3, a.id]);
  const h = await (await requisitar(rota + '/historico', 'GET', consulta)).json();
  assert.deepEqual(
    h.itens.map((e: { acao: string }) => e.acao),
    ['REATIVACAO', 'ARQUIVAMENTO', 'CADASTRO'],
  );
  assert.deepEqual([h.itens[1].motivo, h.itens[1].autor], ['Saída', 'Administração']);
  await enviar('/animais/' + randomUUID() + '/arquivar', 'POST', { versao: 1, motivo: 'Teste' }, 404);
});
test('animal externo fica fora da lista do rebanho e pode não ter brinco', async () => {
  const antes = (await listar()).total;
  await base.banco.db.insert(animais).values([
    { origem: 'EXTERNO', nome: 'Touro de catálogo', sexo: 'M' },
    { origem: 'EXTERNO', brinco: '0047' },
  ]);
  assert.equal((await listar()).total, antes);
  await assert.rejects(base.banco.db.insert(animais).values({ nome: 'Sem brinco' }));
});
test('a busca reconhece nomes acentuados em qualquer caixa', async () => {
  await criar({ brinco: 'AC-1', nome: 'São João' });
  for (const termo of ['são', 'SÃO', 'joão', 'ac-1']) {
    const r = await requisitar('/animais?busca=' + encodeURIComponent(termo), 'GET', consulta);
    assert.equal((await r.json()).total, 1, termo);
  }
});
