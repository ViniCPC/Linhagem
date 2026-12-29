import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api, fornecedorId: string, touro: { id: string; animalId: string };
before(async () => {
  api = await prepararApi();
  fornecedorId = (await criar('/fornecedores', { nome: 'Central fictícia' })).id;
  touro = await criar('/touros', { nome: 'Trovão', central: 'Central A', codigo: 'HOL-001' });
});
after(() => api?.fechar());

const criar = (rota: string, corpo: object, status = 201, quem?: Credencial) =>
  api.enviar(rota, 'POST', corpo, status, quem ?? api.operador);
const ler = (rota: string) => api.enviar(rota, 'GET', undefined, 200, api.consulta);
const consultar = async (texto: string, valores: unknown[] = []) =>
  (await api.base.banco.pool.query(texto, valores)).rows;
let numero = 0;
const animal = (dados: object = {}) => api.criar({ brinco: 'R' + ++numero, sexo: 'F', ...dados });
const postar = (rota: string, corpo: object, chave: string = randomUUID(), quem = api.operador) =>
  api.requisitar(rota, 'POST', quem, corpo, { 'idempotency-key': chave });
async function comChave(
  rota: string,
  corpo: object,
  status: number,
  { chave, quem }: { chave?: string; quem?: Credencial } = {},
) {
  const r = await postar(rota, corpo, chave, quem);
  const json = await r.json();
  assert.equal(r.status, status, JSON.stringify(json));
  return json;
}
async function comLote(doses: number, touroId = touro.id) {
  const { id } = await criar('/lotes', {
    touroId,
    fornecedorId,
    codigo: 'L' + ++numero,
    localizacao: 'Botijão 1',
    custoSituacao: 'DESCONHECIDO',
  });
  if (doses)
    await comChave(
      `/lotes/${id}/movimentos`,
      { tipo: 'ENTRADA', quantidade: doses, motivo: 'Compra' },
      201,
    );
  return id as string;
}
const atual = (matrizId: string, loteId: string, data = '2026-12-10') => ({
  matrizId,
  loteId,
  origem: 'ATUAL',
  data,
});
const inseminar = (corpo: object, status = 201, opcoes: { chave?: string; quem?: Credencial } = {}) =>
  comChave('/inseminacoes', corpo, status, opcoes);
const historica = (matrizId: string, dados: object = {}) =>
  inseminar({ matrizId, origem: 'HISTORICO', data: '2020-05-01', referencia: 'Caderno 3', ...dados });
const cancelar = (id: string, corpo: object, status = 200, quem?: Credencial) =>
  api.enviar(`/inseminacoes/${id}/cancelar`, 'POST', { motivo: 'Teste', ...corpo }, status, quem);
const saldo = async (loteId: string) => (await ler('/lotes/' + loteId)).saldo as number;
const eventos = async (matrizId: string) =>
  (await ler('/inseminacoes?matrizId=' + matrizId)).total as number;
const parir = (dados: object, status = 201) =>
  criar('/partos', { data: '2026-10-01', criaIds: [], ...dados }, status);
const pausa = async (segundos: number) => {
  await consultar(`create or replace function pausar() returns trigger language plpgsql as
    $$ begin perform pg_sleep(${segundos}); return new; end $$`);
  await consultar(`create trigger pausar before insert on auditoria for each row
    when (new.entidade = 'inseminacoes') execute function pausar()`);
};
const pausada = async () => {
  for (let i = 0; i < 100; i++) {
    const [r] = await consultar(
      "select pid from pg_stat_activity where datname = current_database() and wait_event = 'PgSleep'",
    );
    if (r) return r.pid as number;
    await esperar(50);
  }
  throw new Error('A operação não chegou à pausa.');
};
const semPausa = () => consultar('drop trigger if exists pausar on auditoria');

test('uma dose enviada duas vezes gera um evento e uma saída', async () => {
  const [matriz, loteId] = [await animal({ nome: 'Mimosa' }), await comLote(1)];
  const chave = randomUUID();
  const recibo = await inseminar(atual(matriz.id, loteId), 201, { chave });
  assert.deepEqual(
    [recibo.touroId, recibo.movimento.variacao, recibo.movimento.saldoApos],
    [touro.id, -1, 0],
  );
  const repetidos = await Promise.all(
    [1, 2, 3].map(() => inseminar(atual(matriz.id, loteId), 201, { chave })),
  );
  for (const r of repetidos) assert.deepEqual(r, recibo);
  await inseminar(atual(matriz.id, loteId, '2026-12-11'), 409, { chave });
  const extrato = await ler(`/lotes/${loteId}/movimentos`);
  assert.deepEqual(
    extrato.itens.map((m: { tipo: string; saldoApos: number }) => [m.tipo, m.saldoApos]),
    [
      ['SAIDA', 0],
      ['ENTRADA', 1],
    ],
  );
  assert.deepEqual([extrato.itens[0].inseminacaoId, extrato.itens[0].matrizId], [recibo.id, matriz.id]);
  const { itens, total } = await ler('/inseminacoes?matrizId=' + matriz.id);
  assert.equal(total, 1);
  assert.deepEqual(
    [itens[0].origem, itens[0].data, itens[0].touro.nome, itens[0].lote.id, itens[0].autor],
    ['ATUAL', '2026-12-10', 'Trovão', loteId, 'OPERADOR'],
  );
  const d = await ler('/inseminacoes/' + recibo.id);
  assert.deepEqual([d.movimento.id, d.devolucao, d.resultados], [recibo.movimento.id, null, []]);
  // Sem dose não há evento.
  assert.equal((await inseminar(atual(matriz.id, loteId), 409)).codigo, 'SALDO_INSUFICIENTE');
  assert.equal(await eventos(matriz.id), 1);
});
test('carga histórica guarda o que se sabe e não muda o saldo', async () => {
  const [matriz, loteId] = [await animal(), await comLote(5)];
  for (let i = 0; i < 30; i++)
    await historica(matriz.id, {
      data: `2021-${String((i % 12) + 1).padStart(2, '0')}-15`,
      touroId: i % 2 ? touro.id : null,
      referencia: 'Caderno 3, linha ' + i,
    });
  const semData = await historica(matriz.id, { data: null, referencia: 'Caderno 1, sem data' });
  assert.deepEqual([semData.data, semData.touroId, semData.movimento], [null, null, null]);
  assert.equal(await saldo(loteId), 5);
  assert.deepEqual(
    await consultar(
      'select count(*)::int n from movimentos m join inseminacoes i on i.id=m.inseminacao_id where i.matriz_id=$1',
      [matriz.id],
    ),
    [{ n: 0 }],
  );
  const periodo = await ler(`/inseminacoes?matrizId=${matriz.id}&de=2021-03-01&ate=2021-04-30&limite=2`);
  assert.deepEqual([periodo.total, periodo.itens.length], [6, 2]);
  const ultima = await ler(`/inseminacoes?matrizId=${matriz.id}&limite=10&pagina=4`);
  const [antiga] = ultima.itens;
  assert.deepEqual([antiga.id, antiga.touro, antiga.lote], [semData.id, null, null]);
  await api.enviar('/inseminacoes?de=2021-04-01&ate=2021-03-01', 'GET', undefined, 400);
});
test('cada origem aceita apenas os próprios campos e a matriz precisa estar ativa', async () => {
  const [matriz, loteId] = [await animal({ nascimento: '2024-01-01' }), await comLote(3)];
  const base = atual(matriz.id, loteId);
  const h = { matrizId: matriz.id, origem: 'HISTORICO', referencia: 'Caderno' };
  for (const [corpo, campo] of [
    [{ ...base, loteId: null }, 'loteId'],
    [{ ...base, data: null }, 'data'],
    [{ ...base, touroId: touro.id }, 'touroId'],
    [{ ...base, referencia: 'x' }, 'referencia'],
    [{ ...base, loteId: randomUUID() }, 'loteId'],
    [{ ...base, data: '2099-01-01' }, 'data'],
    [{ ...base, data: '2023-12-31' }, 'data'],
    [{ ...base, data: '2026-02-30' }, 'data'],
    [{ ...base, origem: 'OUTRA' }, 'origem'],
    [{ ...h, loteId }, 'loteId'],
    [{ ...h, referencia: null }, 'referencia'],
    [{ ...h, touroId: randomUUID() }, 'touroId'],
  ] as const)
    assert.equal((await inseminar(corpo, 400)).campo, campo, JSON.stringify(corpo));
  assert.equal(
    (await api.requisitar('/inseminacoes', 'POST', api.operador, base)).status,
    400,
    'exige a chave',
  );
  await inseminar(base, 403, { quem: api.consulta });
  const macho = await animal({ sexo: 'M' });
  assert.equal((await inseminar(atual(macho.id, loteId), 409)).codigo, 'ANIMAL_MACHO');
  assert.equal((await inseminar(atual(touro.animalId, loteId), 409)).codigo, 'ANIMAL_EXTERNO');
  await inseminar(atual(randomUUID(), loteId), 404);
  await api.enviar(`/animais/${matriz.id}/arquivar`, 'POST', { versao: 1, motivo: 'Saída' }, 200);
  assert.equal((await inseminar(base, 409)).codigo, 'FICHA_ARQUIVADA');
  assert.deepEqual([await saldo(loteId), await eventos(matriz.id)], [3, 0]);
});
test('queda da conexão depois da baixa preserva o saldo e não deixa evento parcial', async () => {
  const [matriz, loteId] = [await animal(), await comLote(1)];
  const chave = randomUUID();
  await pausa(8);
  try {
    const envio = postar('/inseminacoes', atual(matriz.id, loteId), chave);
    // A pausa ocorre na auditoria do evento, depois da baixa.
    const pid = await pausada();
    await consultar('select pg_terminate_backend($1)', [pid]);
    assert.equal((await envio).status, 500);
  } finally {
    await semPausa();
  }
  assert.deepEqual([await saldo(loteId), await eventos(matriz.id)], [1, 0]);
  assert.equal((await ler(`/lotes/${loteId}/movimentos`)).total, 1);
  const r = await inseminar(atual(matriz.id, loteId), 201, { chave });
  assert.equal(r.movimento.saldoApos, 0);
  assert.equal(await eventos(matriz.id), 1);
});
test('reenviar depois de perder a resposta recupera o recibo original', async () => {
  const [matriz, loteId] = [await animal(), await comLote(2)];
  const chave = randomUUID();
  await pausa(1);
  let repetido;
  try {
    const rede = new AbortController();
    const perdido = fetch(api.url + '/inseminacoes', {
      method: 'POST',
      signal: rede.signal,
      headers: {
        'content-type': 'application/json',
        origin: process.env.APP_ORIGIN || 'http://localhost:4200',
        cookie: api.operador.cookie,
        'x-csrf-token': api.operador.csrf,
        'idempotency-key': chave,
      },
      body: JSON.stringify(atual(matriz.id, loteId)),
    });
    await pausada();
    rede.abort();
    await assert.rejects(perdido);
    // O reenvio encontra a primeira transação ainda aberta e espera por ela.
    repetido = await inseminar(atual(matriz.id, loteId), 201, { chave });
  } finally {
    await semPausa();
  }
  assert.deepEqual([await saldo(loteId), await eventos(matriz.id)], [1, 1]);
  assert.equal((await ler('/inseminacoes?matrizId=' + matriz.id)).itens[0].id, repetido.id);
});
test('duas inseminações disputam a última dose e só uma é gravada', async () => {
  for (let i = 0; i < 4; i++) {
    const loteId = await comLote(1);
    const matrizes = [await animal(), await animal()];
    const r = await Promise.all([
      postar('/inseminacoes', atual(matrizes[0].id, loteId), randomUUID(), api.admin),
      // Nas rodadas pares, a disputa é com uma saída avulsa.
      i % 2
        ? postar('/inseminacoes', atual(matrizes[1].id, loteId))
        : postar(`/lotes/${loteId}/movimentos`, { tipo: 'SAIDA', quantidade: 1, motivo: 'Perda' }),
    ]);
    assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
    const gravados = (await eventos(matrizes[0].id)) + (await eventos(matrizes[1].id));
    const { itens } = await ler(`/lotes/${loteId}/movimentos`);
    assert.deepEqual([await saldo(loteId), itens.length], [0, 2]);
    assert.equal(gravados, itens.filter((m: { inseminacaoId: string }) => m.inseminacaoId).length);
  }
});
test('resultados se acumulam com data e responsável', async () => {
  const [matriz, loteId] = [await animal(), await comLote(1)];
  const { id } = await inseminar(atual(matriz.id, loteId, '2026-09-01'));
  const rota = `/inseminacoes/${id}/resultados`;
  const r = { data: '2026-10-05', resultado: 'INCONCLUSIVO', responsavel: 'Equipe fictícia' };
  await criar(rota, r);
  assert.equal((await criar(rota, r, 409)).codigo, 'RESULTADO_REPETIDO');
  await criar(rota, { ...r, data: '2026-10-20', resultado: 'PRENHE', observacao: 'Informado' });
  for (const [dados, campo] of [
    [{ data: '2026-08-31' }, 'data'],
    [{ data: '2099-01-01' }, 'data'],
    [{ resultado: 'OUTRO' }, 'observacao'],
    [{ resultado: 'TALVEZ' }, 'resultado'],
    [{ responsavel: ' ' }, 'responsavel'],
  ] as const)
    assert.equal((await criar(rota, { ...r, ...dados }, 400)).campo, campo);
  await criar(rota, r, 403, api.consulta);
  await criar(`/inseminacoes/${randomUUID()}/resultados`, r, 404);
  const d = await ler('/inseminacoes/' + id);
  assert.deepEqual(
    d.resultados.map((x: { resultado: string; responsavel: string }) => [x.resultado, x.responsavel]),
    [
      ['INCONCLUSIVO', 'Equipe fictícia'],
      ['PRENHE', 'Equipe fictícia'],
    ],
  );
  await cancelar(id, { doseUsada: true });
  const tarde = { ...r, data: '2026-10-21' };
  assert.equal((await criar(rota, tarde, 409)).codigo, 'INSEMINACAO_CANCELADA');
});
test('cancelar exige decisão e só devolve a dose que não foi usada', async () => {
  const [matriz, loteId] = [await animal(), await comLote(2)];
  const usada = await inseminar(atual(matriz.id, loteId));
  const engano = await inseminar(atual(matriz.id, loteId));
  assert.equal(await saldo(loteId), 0);
  await cancelar(usada.id, { doseUsada: true }, 403, api.operador);
  assert.equal((await cancelar(usada.id, {}, 400)).campo, 'doseUsada');
  await cancelar(usada.id, { doseUsada: true, motivo: ' ' }, 400);
  const c = await cancelar(usada.id, { doseUsada: true });
  assert.deepEqual([c.devolucao, await saldo(loteId)], [null, 0]);
  assert.equal((await cancelar(usada.id, { doseUsada: false }, 409)).codigo, 'JA_CANCELADA');
  // A devolução não aceita o estorno avulso e acontece uma única vez.
  const avulso = await postar(
    `/movimentos/${engano.movimento.id}/estornar`,
    { motivo: 'Teste' },
    randomUUID(),
    api.admin,
  );
  assert.equal((await avulso.json()).codigo, 'MOVIMENTO_DE_INSEMINACAO');
  const simultaneos = await Promise.all(
    [1, 2, 3].map(() =>
      api.requisitar(`/inseminacoes/${engano.id}/cancelar`, 'POST', api.admin, {
        motivo: 'Brinco digitado errado',
        doseUsada: false,
      }),
    ),
  );
  assert.deepEqual(simultaneos.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(await saldo(loteId), 1);
  const { itens, total } = await ler(`/lotes/${loteId}/movimentos`);
  assert.deepEqual([total, itens[0].tipo, itens[0].motivo], [4, 'ESTORNO', 'Brinco digitado errado']);
  const d = await ler('/inseminacoes/' + engano.id);
  assert.deepEqual(
    [d.doseUsada, d.canceladaPor, d.cancelamentoMotivo, d.devolucao.id],
    [false, 'Administração', 'Brinco digitado errado', itens[0].id],
  );
  const antiga = await historica(matriz.id);
  assert.equal((await cancelar(antiga.id, { doseUsada: false }, 400)).campo, 'doseUsada');
  await cancelar(antiga.id, {});
  assert.equal(await saldo(loteId), 1);
  await cancelar(randomUUID(), { doseUsada: true }, 404);
  const rastro = await consultar(
    "select motivo from auditoria where entidade='inseminacoes' and acao='CANCELAMENTO' and entidade_id = any($1)",
    [[usada.id, engano.id, antiga.id]],
  );
  assert.equal(rastro.length, 3);
});
test('parto com duas crias grava a mãe e só recebe pai com confirmação', async () => {
  const [mae, a, b, c] = [
    await animal({ nome: 'Pitanga', nascimento: '2022-01-01' }),
    await animal({ nome: 'Lua' }),
    await animal({ nome: 'Sol', sexo: 'M', nascimento: '2026-10-01' }),
    await animal({ nome: 'Brisa' }),
  ];
  const loteId = await comLote(2);
  const evento = await inseminar(atual(mae.id, loteId, '2026-01-01'));
  const semPai = await parir({ maeId: mae.id, inseminacaoId: evento.id, criaIds: [a.id, b.id] });
  for (const id of [a.id, b.id]) {
    const f = await ler('/animais/' + id);
    assert.deepEqual(
      [f.maeId, f.paiId, f.nascimento, f.filiacaoFonte],
      [mae.id, null, '2026-10-01', 'Parto de 01/10/2026'],
    );
  }
  const { itens } = await ler('/partos?maeId=' + mae.id);
  assert.deepEqual(
    itens[0].crias.map((x: { nome: string }) => x.nome),
    ['Lua', 'Sol'],
  );
  assert.deepEqual([itens[0].inseminacao.id, itens[0].touro.nome], [evento.id, 'Trovão']);
  // Mãe e nascimento seguem o parto enquanto ele valer.
  const outra = await animal();
  const f = await ler('/animais/' + a.id);
  const trocar = { maeId: outra.id, paiId: null, fonte: 'Teste', versao: f.versao };
  assert.equal(
    (await api.enviar(`/animais/${a.id}/filiacao`, 'PUT', trocar, 409)).codigo,
    'PARTO_INCOERENTE',
  );
  const nascimento = { nascimento: '2026-09-30', versao: f.versao, motivo: 'Teste' };
  await api.enviar('/animais/' + a.id, 'PATCH', nascimento, 409);
  assert.equal((await cancelar(evento.id, { doseUsada: true }, 409)).codigo, 'INSEMINACAO_COM_PARTO');
  // Cancelar o parto desfaz só o que ele gravou.
  const cancelarParto = (status: number, quem?: Credencial) =>
    api.enviar(`/partos/${semPai.id}/cancelar`, 'POST', { motivo: 'Mãe trocada' }, status, quem);
  await cancelarParto(403, api.operador);
  await cancelarParto(200);
  await cancelarParto(409);
  const [fa, fb] = [await ler('/animais/' + a.id), await ler('/animais/' + b.id)];
  assert.deepEqual([fa.maeId, fa.nascimento, fa.filiacaoFonte], [null, null, null]);
  assert.deepEqual([fb.maeId, fb.nascimento, fb.filiacaoFonte], [null, '2026-10-01', null]);
  // Com a confirmação, o touro da inseminação passa a ser o pai.
  await parir({
    maeId: mae.id,
    inseminacaoId: evento.id,
    criaIds: [a.id, b.id, c.id],
    paiConfirmado: true,
  });
  for (const id of [a.id, b.id, c.id]) {
    const x = await ler('/animais/' + id);
    assert.deepEqual([x.maeId, x.paiId], [mae.id, touro.animalId]);
    assert.match(x.filiacaoFonte, /pai confirmado pela inseminação de 01\/01\/2026/);
  }
});
test('recusa partos que contradizem mãe, evento ou fichas', async () => {
  const [mae, outra, cria] = [await animal(), await animal(), await animal()];
  const loteId = await comLote(3);
  const evento = await inseminar(atual(outra.id, loteId, '2026-01-01'));
  const base = { maeId: mae.id };
  const conferir = async (dados: object, status: number, codigo: string) =>
    assert.equal((await parir({ ...base, ...dados }, status)).codigo, codigo);
  await conferir({ inseminacaoId: evento.id }, 409, 'MATRIZ_DIVERGENTE');
  await conferir({ inseminacaoId: randomUUID() }, 400, 'REFERENCIA_AUSENTE');
  await conferir({ paiConfirmado: true }, 400, 'PAI_NAO_IDENTIFICADO');
  await conferir({ data: '2099-01-01' }, 400, 'DATA_FUTURA');
  await conferir({ criaIds: [randomUUID()] }, 400, 'CRIA_AUSENTE');
  await conferir({ criaIds: [cria.id, cria.id] }, 400, 'ENTRADA_INVALIDA');
  await conferir({ criaIds: [mae.id] }, 400, 'PROPRIO_ANIMAL');
  await conferir({ criaIds: [touro.animalId] }, 409, 'ANIMAL_EXTERNO');
  const semTouro = await historica(mae.id, { data: null });
  await conferir({ inseminacaoId: semTouro.id, paiConfirmado: true }, 400, 'PAI_NAO_IDENTIFICADO');
  await parir({ maeId: outra.id, inseminacaoId: evento.id, data: '2025-12-31' }, 400);
  const nascida = await animal({ nascimento: '2026-09-01' });
  await conferir({ criaIds: [nascida.id] }, 409, 'NASCIMENTO_DIVERGENTE');
  await parir({ maeId: (await animal({ sexo: 'M' })).id }, 409);
  await criar('/partos', { ...base, data: '2026-10-01', criaIds: [] }, 403, api.consulta);
  // Uma cria recusada desfaz também a outra.
  await conferir({ criaIds: [cria.id, nascida.id] }, 409, 'NASCIMENTO_DIVERGENTE');
  assert.equal((await ler('/animais/' + cria.id)).maeId, null);
  assert.equal((await ler('/partos?maeId=' + mae.id)).total, 0);
  // Um parto pode ficar sem ficha de cria, mas não se repete no mesmo dia.
  await parir({ ...base, inseminacaoId: semTouro.id, observacao: 'Duas crias sem ficha' });
  await conferir({}, 409, 'PARTO_REPETIDO');
  await conferir({ data: '2026-10-02', inseminacaoId: semTouro.id }, 409, 'INSEMINACAO_COM_PARTO');
  await parir({ maeId: outra.id, criaIds: [cria.id] });
  await conferir({ data: '2025-01-01', criaIds: [cria.id] }, 409, 'FILIACAO_DIVERGENTE');
  const cancelada = await inseminar(atual(outra.id, loteId, '2024-01-01'));
  await cancelar(cancelada.id, { doseUsada: true });
  const tarde = { maeId: outra.id, data: '2024-10-01', inseminacaoId: cancelada.id };
  assert.equal((await parir(tarde, 409)).codigo, 'INSEMINACAO_CANCELADA');
  for (const correcao of [{ sexo: 'M' }, { nascimento: '2026-02-01' }])
    await api.enviar('/animais/' + outra.id, 'PATCH', { ...correcao, versao: 1, motivo: 'x' }, 409);
});
test('histórico reúne os registros pela data do fato, com a origem de cada um', async () => {
  const [mae, cria, loteId] = [await animal(), await animal(), await comLote(1)];
  const { id } = await inseminar(atual(mae.id, loteId, '2025-12-20'));
  await historica(mae.id, { data: null, referencia: 'Sem data' });
  await historica(mae.id, { touroId: touro.id });
  await criar(`/inseminacoes/${id}/resultados`, {
    data: '2026-01-25',
    resultado: 'PRENHE',
    responsavel: 'Equipe',
  });
  await criar(`/animais/${mae.id}/lactacoes`, { inicio: '2024-03-01', fim: '2025-01-10' });
  await criar(`/animais/${mae.id}/ocorrencias`, {
    data: '2025-06-01',
    tipo: 'OBSERVACAO',
    descricao: 'Mancando',
    responsavel: 'Tratador',
  });
  await parir({ maeId: mae.id, inseminacaoId: id, criaIds: [cria.id], data: '2026-09-25' });
  const { itens, total } = await ler(`/animais/${mae.id}/historico`);
  assert.deepEqual(itens.map((i: { origem: string; data: string }) => [i.origem, i.data]).slice(1), [
    ['PARTO', '2026-09-25'],
    ['RESULTADO', '2026-01-25'],
    ['INSEMINACAO', '2025-12-20'],
    ['OCORRENCIA', '2025-06-01'],
    ['LACTACAO', '2024-03-01'],
    ['INSEMINACAO', '2020-05-01'],
    ['INSEMINACAO', null],
  ]);
  assert.deepEqual([total, itens[0].origem, itens[0].acao], [8, 'FICHA', 'CADASTRO']);
  const [antiga, recente] = [itens[6].detalhes, itens[3].detalhes];
  assert.deepEqual([antiga.registro, antiga.touro, antiga.lote], ['HISTORICO', 'Trovão', null]);
  assert.deepEqual([recente.registro, recente.touro], ['ATUAL', 'Trovão']);
  const segunda = await ler(`/animais/${mae.id}/historico?limite=3&pagina=2`);
  assert.deepEqual([segunda.total, segunda.itens], [8, itens.slice(3, 6)]);
  const daCria = (await ler(`/animais/${cria.id}/historico`)).itens;
  const parto = daCria.find((i: { origem: string }) => i.origem === 'PARTO');
  assert.equal(parto.detalhes.papel, 'CRIA');
  assert.ok(daCria.some((i: { acao: string }) => i.acao === 'NASCIMENTO'));
});
test('todo saldo continua igual ao extrato e toda inseminação atual tem uma baixa', async () => {
  assert.deepEqual(
    await consultar(`select l.id from lotes l left join movimentos m on m.lote_id = l.id
      group by l.id having l.saldo <> coalesce(sum(m.variacao), 0)`),
    [],
  );
  assert.deepEqual(
    await consultar(`select i.id from inseminacoes i
      left join movimentos m on m.inseminacao_id = i.id and m.tipo = 'SAIDA'
      where (i.origem = 'ATUAL') <> (m.id is not null)`),
    [],
  );
});
