import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { auditoria, lactacoes, producoes } from '../../src/plataforma/schema';
import { dataNaFazenda, somarDias } from '../../src/plataforma/tempo';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api;
before(async () => {
  api = await prepararApi();
});
after(() => api?.fechar());

const hoje = dataNaFazenda();
let numero = 0;
const vaca = (dados: object = {}) => api.criar({ brinco: 'V' + ++numero, sexo: 'F', ...dados });
const abrir = (id: string, dados: object, status = 201, quem: Credencial = api.operador) =>
  api.enviar(`/animais/${id}/lactacoes`, 'POST', dados, status, quem);
const lancar = (id: string, data: string, litros: unknown, status = 201, quem = api.operador) =>
  api.enviar(
    `/animais/${id}/producoes`,
    'POST',
    { data, litros, origem: 'Medidor fictício' },
    status,
    quem,
  );
const ler = (rota: string) => api.enviar(rota, 'GET', undefined, 200, api.consulta);

test('duas medições com uma lacuna somam 52,50 em dois dias', async () => {
  const { id } = await vaca();
  await lancar(id, '2026-01-10', '25.50');
  const l = await lancar(id, '2026-01-12', '27.0');
  assert.equal(l.litros, '27.00');
  const r = await ler(`/animais/${id}/producoes?de=2026-01-10&ate=2026-01-12`);
  assert.deepEqual([r.totalLitros, r.diasMedidos, r.mediaLitros], ['52.50', 2, '26.25']);
  assert.deepEqual(
    r.itens.map((i: { data: string }) => i.data),
    ['2026-01-12', '2026-01-10'],
  );
  assert.deepEqual([r.itens[0].origem, r.itens[0].autor], ['Medidor fictício', 'OPERADOR']);
  const vazio = await ler(`/animais/${id}/producoes?de=2026-01-11&ate=2026-01-11`);
  assert.deepEqual([vazio.totalLitros, vazio.diasMedidos, vazio.mediaLitros], ['0.00', 0, null]);
});
test('três medições com zero preservado, sem erro binário e sem o tanque', async () => {
  const { id } = await vaca();
  await api.enviar(
    '/tanque',
    'POST',
    { data: '2026-02-01', litros: '4321.09', origem: 'Régua' },
    201,
    api.operador,
  );
  await lancar(id, '2026-02-01', '0.10');
  await lancar(id, '2026-02-02', '0.20');
  await lancar(id, '2026-02-03', '0');
  const r = await ler(`/animais/${id}/producoes?de=2026-02-01&ate=2026-02-03`);
  assert.deepEqual([r.totalLitros, r.diasMedidos, r.itens[0].litros], ['0.30', 3, '0.00']);
  assert.match(r.mediaLitros, /^0\.10*$/);
  const tanque = await ler('/tanque?de=2026-02-01&ate=2026-02-03');
  assert.deepEqual([tanque.totalLitros, tanque.diasMedidos], ['4321.09', 1]);
});
test('recusa valores, datas e duplicidade inválidos', async () => {
  const { id } = await vaca({ nascimento: '2024-01-01' });
  for (const litros of ['-1', '1.234', '1,5', '', 'abc', '1000', 25.5, null])
    assert.equal((await lancar(id, '2026-01-10', litros, 400)).campo, 'litros');
  await lancar(id, somarDias(hoje, 1), '10', 400);
  await lancar(id, '2023-12-31', '10', 400);
  await lancar(id, '2026-02-30', '10', 400);
  await lancar(id, hoje, '10');
  const simultaneas = await Promise.all(
    ['11', '12', '13'].map((litros) =>
      api.requisitar(`/animais/${id}/producoes`, 'POST', api.operador, {
        data: '2026-03-01',
        litros,
        origem: 'Teste',
      }),
    ),
  );
  assert.deepEqual(simultaneas.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal((await lancar(id, '2026-03-01', '10', 409)).codigo, 'DIA_JA_LANCADO');
  await lancar(id, '2026-03-02', '10', 403, api.consulta);
  await lancar((await vaca({ sexo: 'M' })).id, '2026-03-01', '10', 409);
  for (const q of ['de=2026-02-02&ate=2026-02-01', 'de=2024-01-01&ate=2026-01-01', 'de=ontem'])
    assert.equal(
      (await api.requisitar(`/animais/${id}/producoes?${q}`, 'GET', api.consulta)).status,
      400,
    );
  await assert.rejects(
    api.base.banco.db.update(producoes).set({ litros: '-1' }).where(eq(producoes.animalId, id)),
  );
});
test('correção de leite exige ADMIN, versão e motivo e deixa rastro', async () => {
  const { id } = await vaca();
  const a = await lancar(id, '2026-01-10', '25.50');
  await lancar(id, '2026-01-11', '20');
  const corrigir = (dados: object, status: number, quem = api.admin) =>
    api.enviar('/producoes/' + a.id, 'PATCH', { versao: 1, motivo: 'Leitura', ...dados }, status, quem);
  await corrigir({ litros: '26.50' }, 403, api.operador);
  await corrigir({ litros: '26.50', motivo: '' }, 400);
  await corrigir({}, 400);
  await corrigir({ data: '2026-01-11' }, 409);
  const r = await Promise.all(
    ['26.50', '27.50'].map((litros) =>
      api.requisitar('/producoes/' + a.id, 'PATCH', api.admin, { litros, versao: 1, motivo: 'Leitura' }),
    ),
  );
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  await corrigir({ data: '2026-01-09', versao: 2 }, 200);
  const { itens } = await ler(`/animais/${id}/producoes?de=2026-01-01&ate=2026-01-31`);
  const item = itens.find((i: { id: string }) => i.id === a.id);
  assert.deepEqual([item.data, item.versao, item.correcoes.length], ['2026-01-09', 3, 2]);
  assert.equal(item.correcoes[1].antes.litros, '25.50');
  assert.deepEqual([item.correcoes[1].autor, item.correcoes[1].motivo], ['Administração', 'Leitura']);
});
test('tanque aceita um total por dia e correção com rastro', async () => {
  const corpo = { data: '2026-04-01', litros: '3500.75', origem: 'Régua' };
  const t = await api.enviar('/tanque', 'POST', corpo, 201, api.operador);
  await api.enviar('/tanque', 'POST', corpo, 409, api.operador);
  await api.enviar('/tanque', 'POST', { ...corpo, data: somarDias(hoje, 1) }, 400);
  await api.enviar('/tanque', 'POST', { ...corpo, animalId: t.id }, 400);
  const mudanca = { litros: '3400', versao: 1, motivo: 'Régua conferida' };
  await api.enviar('/tanque/' + t.id, 'PATCH', mudanca, 403, api.operador);
  assert.equal((await api.enviar('/tanque/' + t.id, 'PATCH', mudanca, 200)).litros, '3400.00');
  await api.enviar('/tanque/' + t.id, 'PATCH', mudanca, 409);
  const r = await ler('/tanque?de=2026-04-01&ate=2026-04-01');
  assert.equal(r.itens[0].correcoes[0].antes.litros, '3500.75');
});
test('períodos adjacentes valem e sobreposições falham', async () => {
  const { id } = await vaca();
  await abrir(id, { inicio: '2025-01-01', fim: '2025-10-01' });
  await abrir(id, { inicio: '2025-10-01' });
  assert.equal((await abrir(id, { inicio: '2025-12-01' }, 409)).codigo, 'PERIODO_SOBREPOSTO');
  await abrir(id, { inicio: '2025-09-30', fim: '2025-10-01' }, 409);
  await abrir(id, { inicio: '2024-12-01' }, 409);
  await abrir(id, { inicio: '2024-05-01', fim: '2024-05-01' }, 400);
  await abrir(id, { inicio: somarDias(hoje, 1) }, 400);
  await abrir(id, { inicio: '2024-01-01', fim: somarDias(hoje, 2) }, 400);
  await abrir(id, {}, 400);
  assert.equal((await ler(`/animais/${id}/lactacoes`)).itens.length, 2);
  const outra = await vaca();
  const r = await Promise.all(
    ['2026-01-01', '2026-02-01', '2026-03-01'].map((inicio) =>
      api.requisitar(`/animais/${outra.id}/lactacoes`, 'POST', api.operador, { inicio }),
    ),
  );
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409, 409]);
  // A restrição também vale fora da API.
  await assert.rejects(
    api.base.banco.db.insert(lactacoes).values({ animalId: outra.id, inicio: '2026-06-01' }),
  );
});
test('período que termina amanhã inclui hoje e resolve a pendência', async () => {
  const amanha = somarDias(hoje, 1);
  const aviso = { data: hoje, fonte: 'Contagem informada' };
  const contar = async () => (await ler('/lactacoes/resumo')).pendentes;
  const pendente = async (id: string) => (await ler(`/animais/${id}/lactacoes`)).pendente;
  const antes = await contar();
  // Abrir um período que inclui hoje responde à dúvida, mesmo com fim conhecido.
  const { id } = await vaca();
  await api.enviar(`/animais/${id}/lactacao-pendente`, 'POST', aviso, 201);
  const l = await abrir(id, { inicio: '2026-01-10', fim: hoje });
  assert.ok(await pendente(id), 'hoje já está fora do período');
  // Corrigir o fim para amanhã passa a incluir hoje.
  const mudanca = { versao: 1, motivo: 'Fim conferido', fim: amanha };
  await api.enviar('/lactacoes/' + l.id, 'PATCH', mudanca, 200);
  assert.equal(await pendente(id), null);
  const outra = await vaca();
  await api.enviar(`/animais/${outra.id}/lactacao-pendente`, 'POST', aviso, 201);
  await abrir(outra.id, { inicio: '2026-01-10', fim: amanha });
  assert.equal(await pendente(outra.id), null);
  // O mesmo critério impede marcar como pendente quem já está documentado hoje.
  const recusa = await api.enviar(`/animais/${outra.id}/lactacao-pendente`, 'POST', aviso, 409);
  assert.equal(recusa.codigo, 'LACTACAO_ABERTA');
  assert.equal(await contar(), antes);
});
test('operador fecha o período aberto e somente ADMIN corrige', async () => {
  const { id } = await vaca();
  const l = await abrir(id, { inicio: '2026-01-10' });
  const mudar = (dados: object, status: number, quem = api.admin) =>
    api.enviar('/lactacoes/' + l.id, 'PATCH', { versao: 1, motivo: 'Teste', ...dados }, status, quem);
  await mudar({ inicio: '2026-01-09' }, 403, api.operador);
  await mudar({ inicio: '2026-01-09', fim: '2026-03-01' }, 403, api.operador);
  await mudar({ fim: '2026-01-10' }, 400, api.operador);
  assert.equal((await mudar({ fim: somarDias(hoje, 1) }, 200, api.operador)).versao, 2);
  await mudar({ fim: '2026-03-01', versao: 2 }, 403, api.operador);
  await mudar({ fim: '2026-03-01' }, 409);
  await mudar({ inicio: '2026-01-09', fim: '2026-03-01', versao: 2 }, 200);
  await abrir(id, { inicio: '2026-03-01' });
  assert.equal((await mudar({ fim: null, versao: 3 }, 409)).codigo, 'PERIODO_SOBREPOSTO');
  const { itens } = await ler(`/animais/${id}/lactacoes`);
  assert.deepEqual([itens[1].inicio, itens[1].correcoes.length], ['2026-01-09', 2]);
});
test('o resumo e o painel contam as mesmas lactações, com e sem sexo informado', async () => {
  const comparar = async () => {
    const resumo = await ler('/lactacoes/resumo');
    const { cartoes } = await ler('/painel');
    const cartao = (codigo: string) => cartoes.find((c: { codigo: string }) => c.codigo === codigo);
    const lactacao = cartao('EM_LACTACAO');
    const semSexo = lactacao.cobertura.find((c: { campo: string }) => c.campo === 'lactacaoSemSexo');
    assert.deepEqual(resumo, {
      documentadas: lactacao.valor,
      semSexo: semSexo.valor,
      pendentes: cartao('LACTACAO_PENDENTE').valor,
    });
    return resumo;
  };
  const antes = await comparar();
  const { id: femea } = await vaca();
  const { id: semSexo } = await api.criar({ brinco: 'LAC-SEM-SEXO' });
  for (const id of [femea, semSexo]) await abrir(id, { inicio: '2026-02-01' });
  assert.deepEqual(await comparar(), {
    ...antes,
    documentadas: antes.documentadas + 1,
    semSexo: antes.semSexo + 1,
  });
  // O animal arquivado sai dos dois.
  await api.enviar(`/animais/${femea}/arquivar`, 'POST', { versao: 1, motivo: 'Teste' }, 200);
  assert.deepEqual(await comparar(), { ...antes, semSexo: antes.semSexo + 1 });
});
test('lactação sem início conhecido fica pendente e é contada à parte', async () => {
  const antes = await ler('/lactacoes/resumo');
  const trilha = () =>
    api.base.banco.db.select().from(auditoria).where(eq(auditoria.entidade, 'lactacoes_pendentes'));
  const anteriores = (await trilha()).length;
  const { id, brinco } = await vaca();
  const rota = `/animais/${id}/lactacao-pendente`;
  const aviso = { data: hoje, fonte: 'Contagem informada' };
  await api.enviar(rota, 'POST', aviso, 201, api.operador);
  await api.enviar(rota, 'POST', aviso, 409, api.operador);
  assert.deepEqual(await ler('/lactacoes/resumo'), {
    ...antes,
    pendentes: antes.pendentes + 1,
  });
  const lista = await ler(`/lactacoes/resumo`).then(() => ler('/animais?lactacao=PENDENTE'));
  assert.deepEqual(
    lista.itens.map((a: { brinco: string }) => a.brinco),
    [brinco],
  );
  const l = await ler(`/animais/${id}/lactacoes`);
  assert.deepEqual([l.itens, l.pendente.fonte], [[], 'Contagem informada']);
  // Um período antigo não resolve a dúvida sobre a lactação atual.
  await abrir(id, { inicio: '2024-01-01', fim: '2024-10-01' });
  assert.ok((await ler(`/animais/${id}/lactacoes`)).pendente);
  await abrir(id, { inicio: '2026-05-01' });
  assert.equal((await ler(`/animais/${id}/lactacoes`)).pendente, null);
  assert.deepEqual(await ler('/lactacoes/resumo'), {
    ...antes,
    documentadas: antes.documentadas + 1,
  });
  assert.ok(
    (await ler('/animais?lactacao=DOCUMENTADA&limite=100')).itens.some(
      (a: { id: string }) => a.id === id,
    ),
  );
  await api.enviar(rota, 'POST', aviso, 409);
  const outra = await vaca();
  const r2 = `/animais/${outra.id}/lactacao-pendente`;
  await api.enviar(r2, 'POST', aviso, 201);
  await api.enviar(r2 + '/descartar', 'POST', { motivo: 'Já seca' }, 403, api.operador);
  await api.enviar(r2 + '/descartar', 'POST', { motivo: 'Já seca' }, 200);
  await api.enviar(r2 + '/descartar', 'POST', { motivo: 'Já seca' }, 404);
  assert.equal((await trilha()).length, anteriores + 4);
});
test('ficha arquivada e correções de cadastro respeitam os registros', async () => {
  const a = await vaca();
  await lancar(a.id, '2026-01-10', '10');
  const corrigir = (dados: object, status: number) =>
    api.enviar('/animais/' + a.id, 'PATCH', { versao: 1, motivo: 'Teste', ...dados }, status);
  assert.equal((await corrigir({ sexo: 'M' }, 409)).codigo, 'REGISTRO_INCOERENTE');
  await corrigir({ nascimento: '2026-01-11' }, 409);
  await corrigir({ nascimento: '2022-01-11' }, 200);
  await api.enviar(`/animais/${a.id}/arquivar`, 'POST', { versao: 2, motivo: 'Venda' }, 200);
  assert.equal((await lancar(a.id, '2026-01-11', '10', 409)).codigo, 'FICHA_ARQUIVADA');
  assert.equal(
    (await ler(`/animais/${a.id}/producoes?de=2026-01-10&ate=2026-01-10`)).totalLitros,
    '10.00',
  );
});
