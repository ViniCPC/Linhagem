import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { auditoria } from '../../src/plataforma/schema';
import { dataNaFazenda } from '../../src/plataforma/tempo';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api;
type Item = { acao: string; autor: string | null; instante: string; entidadeId: string };
const ler = (filtro = '', status = 200, quem: Credencial = api.admin) =>
  api.enviar('/auditoria?' + filtro, 'GET', undefined, status, quem);
before(async () => {
  api = await prepararApi();
});
after(() => api?.fechar());

test('ADMIN encontra quem criou e quem corrigiu uma ficha', async () => {
  const ficha = await api.criar({ brinco: '0047', nome: 'Mimosa' });
  await api.enviar(
    '/animais/' + ficha.id,
    'PATCH',
    { nome: 'Mimosa II', versao: 1, motivo: 'Nome trocado no caderno' },
    200,
  );
  const trilha = await ler('entidade=animais&entidadeId=' + ficha.id);
  assert.equal(trilha.total, 2);
  assert.deepEqual(
    trilha.itens.map((i: Item) => [i.acao, i.autor]),
    [
      ['CORRECAO', 'Administração'],
      ['CADASTRO', 'OPERADOR'],
    ],
  );
  assert.equal(trilha.itens[0].detalhes.antes.nome, 'Mimosa');
  assert.equal(trilha.itens[0].detalhes.depois.nome, 'Mimosa II');
  const autor = trilha.itens[1].autorId;
  assert.equal((await ler(`acao=CADASTRO&entidade=animais&autorId=${autor}`)).total, 1);
  assert.equal((await ler('entidadeId=' + randomUUID())).total, 0);
  // Tentar alterar a trilha não é uma operação da API.
  assert.equal((await api.requisitar('/auditoria', 'POST', api.admin, {})).status, 404);
});

test('a trilha é paginada, não expõe segredos e só o ADMIN consulta', async () => {
  for (const quem of [api.operador, api.consulta])
    assert.equal((await ler('', 403, quem)).codigo, 'SEM_PERMISSAO');
  assert.equal((await api.requisitar('/auditoria')).status, 401);
  const primeira = await ler('limite=2');
  assert.deepEqual([primeira.itens.length, primeira.pagina, primeira.limite], [2, 1, 2]);
  const segunda = await ler('limite=2&pagina=2');
  assert.notEqual(primeira.itens[0].id, segunda.itens[0].id);
  const tudo = JSON.stringify(await ler('limite=100'));
  assert.doesNotMatch(tudo, /senha|argon2|token|resumo/i);
  for (const filtro of ['limite=101', 'autorId=1', 'acao=a%3Bb', 'de=2026-02-30', 'outro=1'])
    assert.equal((await ler(filtro, 400)).codigo, 'ENTRADA_INVALIDA', filtro);
  assert.equal((await ler('de=2026-02-02&ate=2026-02-01', 400)).codigo, 'INTERVALO_INVALIDO');
});

test('o período inclui o primeiro e o último dia no fuso da fazenda', async () => {
  const entidadeId = randomUUID();
  const instantes = [
    '2026-03-10T02:59:59.999Z', // 09/03, 23:59 na fazenda
    '2026-03-10T03:00:00.000Z', // 10/03, 00:00
    '2026-03-12T02:59:59.999Z', // 11/03, 23:59
    '2026-03-12T03:00:00.000Z', // 12/03, 00:00
  ];
  await api.base.banco.db.insert(auditoria).values(
    instantes.map((instante) => ({
      entidade: 'teste',
      entidadeId,
      acao: 'PERIODO',
      motivo: 'Limite do dia',
      instante: new Date(instante),
    })),
  );
  const { itens } = await ler('entidade=teste&de=2026-03-10&ate=2026-03-11&ordenar=antigas');
  assert.deepEqual(
    itens.map((i: Item) => i.instante),
    instantes.slice(1, 3),
  );
  assert.equal(itens[0].autor, null);
  const hoje = dataNaFazenda();
  assert.ok((await ler(`de=${hoje}&ate=${hoje}`)).total > 0);
});
