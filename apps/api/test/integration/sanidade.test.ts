import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { dataNaFazenda, somarDias } from '../../src/plataforma/tempo';
import { prepararApi, type Api } from '../helpers/api';

let api: Api, rota: string;
before(async () => {
  api = await prepararApi();
  const a = await api.criar({ brinco: 'S1', nascimento: '2024-01-01' });
  rota = `/animais/${a.id}/ocorrencias`;
});
after(() => api?.fechar());
const texto = {
  data: '2026-01-10',
  tipo: 'OBSERVACAO',
  descricao: 'Mancando da pata esquerda.\nComeu normalmente.',
  responsavel: 'Tratador fictício',
};

test('separa observação de diagnóstico e preserva o texto', async () => {
  const o = await api.enviar(rota, 'POST', texto, 201, api.operador);
  assert.deepEqual([o.descricao, o.categoria, o.versao], [texto.descricao, null, 1]);
  const d = {
    ...texto,
    tipo: 'DIAGNOSTICO',
    categoria: 'Casco',
    responsavel: 'Veterinária fictícia',
    data: '2026-01-11',
  };
  await api.enviar(rota, 'POST', d, 201, api.operador);
  await api.enviar(rota, 'POST', texto, 201, api.operador);
  const r = await api.enviar(rota + '?limite=2', 'GET', undefined, 200, api.consulta);
  assert.deepEqual([r.total, r.itens.length, r.itens[0].tipo], [3, 2, 'DIAGNOSTICO']);
  assert.equal(r.itens[0].autor, 'OPERADOR');
});
test('valida campos, datas e perfis', async () => {
  for (const [campo, valor] of [
    ['data', somarDias(dataNaFazenda(), 1)],
    ['data', '2023-12-31'],
    ['tipo', 'SUSPEITA'],
    ['descricao', ' '],
    ['descricao', 'x'.repeat(2001)],
    ['responsavel', undefined],
    ['tratamento', 'x'],
  ] as const)
    assert.equal((await api.enviar(rota, 'POST', { ...texto, [campo]: valor }, 400)).campo, campo);
  await api.enviar(rota, 'POST', texto, 403, api.consulta);
});
test('correção exige ADMIN, versão e justificativa e mostra o texto anterior', async () => {
  const o = await api.enviar(rota, 'POST', { ...texto, data: '2026-02-01' }, 201, api.operador);
  const corrigir = (dados: object, status: number, quem = api.admin) =>
    api.enviar('/ocorrencias/' + o.id, 'PATCH', { versao: 1, motivo: 'Lado', ...dados }, status, quem);
  await corrigir({ descricao: 'Direita' }, 403, api.operador);
  await corrigir({ descricao: 'Direita', motivo: undefined }, 400);
  await corrigir({}, 400);
  await corrigir({ data: '2023-01-01' }, 400);
  await corrigir({ descricao: 'Direita' }, 200);
  await corrigir({ descricao: 'Outra' }, 409);
  const { itens } = await api.enviar(rota, 'GET', undefined, 200, api.consulta);
  const item = itens.find((i: { id: string }) => i.id === o.id);
  assert.equal(item.descricao, 'Direita');
  assert.deepEqual(
    item.correcoes.map((c: { motivo: string; antes: { descricao: string } }) => [
      c.motivo,
      c.antes.descricao,
    ]),
    [['Lado', texto.descricao]],
  );
});
