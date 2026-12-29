import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { count, eq, sql } from 'drizzle-orm';
import { Client } from 'pg';
import { animais, lotes, movimentos } from '../../src/plataforma/schema';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api, fornecedor: { id: string }, touro: { id: string; animalId: string };
before(async () => {
  api = await prepararApi();
  fornecedor = await criar('/fornecedores', { nome: 'Central fictícia' });
  touro = await criar('/touros', { nome: 'Trovão', central: 'Central A', codigo: 'hol-001' });
});
after(() => api?.fechar());

const criar = (rota: string, corpo: object, status = 201, quem?: Credencial) =>
  api.enviar(rota, 'POST', corpo, status, quem ?? api.operador);
const ler = (rota: string) => api.enviar(rota, 'GET', undefined, 200, api.consulta);
let numero = 0;
const lote = (dados: object = {}, status = 201) =>
  criar(
    '/lotes',
    {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo: 'L' + ++numero,
      localizacao: 'Botijão 1, caneca 2',
      custoSituacao: 'DESCONHECIDO',
      ...dados,
    },
    status,
  );
async function comChave(
  rota: string,
  corpo: object,
  status: number,
  { chave = randomUUID() as string | undefined, quem = api.admin } = {},
) {
  const r = await api.requisitar(
    rota,
    'POST',
    quem,
    corpo,
    chave === undefined ? {} : { 'idempotency-key': chave },
  );
  const json = await r.json();
  assert.equal(r.status, status, JSON.stringify(json));
  return json;
}
const mover = (
  id: string,
  tipo: string,
  quantidade: unknown,
  status = 201,
  opcoes: { chave?: string; quem?: Credencial } = {},
) => comChave(`/lotes/${id}/movimentos`, { tipo, quantidade, motivo: 'Teste' }, status, opcoes);
const estornar = (id: string, status = 201, opcoes: { chave?: string; quem?: Credencial } = {}) =>
  comChave(`/movimentos/${id}/estornar`, { motivo: 'Lançado por engano' }, status, opcoes);
async function comLote(doses: number) {
  const { id } = await lote();
  await mover(id, 'ENTRADA', doses);
  return id as string;
}
const totalMovimentos = async (id: string) =>
  (await api.base.banco.db.select({ n: count() }).from(movimentos).where(eq(movimentos.loteId, id)))[0]
    .n;

test('touro externo entra no catálogo sem alterar a contagem do rebanho', async () => {
  await api.criar({ brinco: '0047', sexo: 'F' });
  const antes = await ler('/animais?situacao=todos');
  const t = await criar('/touros', { nome: 'Relâmpago', central: 'Central A', codigo: 'HOL-002' });
  assert.equal((await ler('/animais?situacao=todos')).total, antes.total);
  const ficha = await ler('/animais/' + t.animalId);
  assert.deepEqual([ficha.origem, ficha.sexo, ficha.brinco], ['EXTERNO', 'M', null]);
  const externos = await ler('/animais?origem=EXTERNO&busca=rel');
  assert.deepEqual(
    externos.itens.map((a: { id: string }) => a.id),
    [t.animalId],
  );
  // O código não muda com caixa ou espaços.
  await criar('/touros', { nome: 'Outro', central: 'central a', codigo: ' hol-002 ' }, 409);
  assert.equal((await ler('/animais?origem=EXTERNO&busca=outro')).total, 0);
  await criar('/touros', { nome: 'Outro', central: 'Central B', codigo: 'HOL-002' });
  await api.enviar(`/animais/${t.animalId}/arquivar`, 'POST', { versao: 1, motivo: 'Teste' }, 409);
});
test('ancestral existente vira touro sem duplicar a identidade', async () => {
  const pai = await api.criar({ brinco: 'P1', sexo: 'M', nome: 'Patriarca' });
  const cria = await api.criar({ brinco: 'P2' });
  const vincular = (id: string, paiId: string) =>
    api.enviar(
      `/animais/${id}/filiacao`,
      'PUT',
      { paiId, maeId: null, fonte: 'Catálogo', versao: 1 },
      200,
    );
  await vincular(cria.id, pai.id);
  const [{ n }] = await api.base.banco.db.select({ n: count() }).from(animais);
  const dados = { animalId: pai.id, central: 'Própria', codigo: 'P1' };
  const t = await criar('/touros', dados);
  assert.equal(t.animalId, pai.id);
  assert.equal((await api.base.banco.db.select({ n: count() }).from(animais))[0].n, n);
  assert.equal((await criar('/touros', { ...dados, codigo: 'P9' }, 409)).codigo, 'TOURO_EXISTENTE');
  // O touro externo também pode ser indicado como pai.
  const outra = await api.criar({ brinco: 'P3' });
  await vincular(outra.id, touro.animalId);
  assert.equal((await ler(`/animais/${outra.id}/ancestrais`)).pai.nome, 'Trovão');
  const vaca = await api.criar({ brinco: 'P4', sexo: 'F' });
  const semSexo = await api.criar({ brinco: 'P5' });
  for (const { id } of [vaca, semSexo])
    await criar('/touros', { animalId: id, central: 'X', codigo: 'X' }, 409);
  await api.enviar(
    '/animais/' + touro.animalId,
    'PATCH',
    { nome: null, versao: 1, motivo: 'Teste' },
    400,
  );
  await criar('/touros', { central: 'X', codigo: 'X' }, 400);
  await criar('/touros', { ...dados, nome: 'Dois' }, 400);
  await criar('/touros', { animalId: randomUUID(), central: 'X', codigo: 'X' }, 400);
  for (const sexo of ['F', null])
    await api.enviar('/animais/' + pai.id, 'PATCH', { sexo, versao: 1, motivo: 'Teste' }, 409);
});
test('fornecedor é único e o custo distingue desconhecido, doação e zero', async () => {
  const f = await criar('/fornecedores', { nome: 'Sêmen Sul', documento: '12.345.678/0001-95' });
  assert.equal(f.documento, '12345678000195');
  await criar('/fornecedores', { nome: 'sêmen sul' }, 409);
  await criar('/fornecedores', { nome: 'Outro', documento: '12345678000195' }, 409);
  await criar('/fornecedores', { nome: 'Outro', documento: '123' }, 400);
  await criar('/fornecedores', { nome: 'Outro' }, 403, api.consulta);
  const custo = async (situacao: string, centavos?: unknown, status = 201) => {
    const l = await lote({ custoSituacao: situacao, custoCentavos: centavos }, status);
    return [l.custoSituacao, l.custoCentavos];
  };
  assert.deepEqual(await custo('DESCONHECIDO'), ['DESCONHECIDO', null]);
  assert.deepEqual(await custo('DOACAO'), ['DOACAO', 0]);
  assert.deepEqual(await custo('INFORMADO', 0), ['INFORMADO', 0]);
  assert.deepEqual(await custo('INFORMADO', 4590), ['INFORMADO', 4590]);
  await custo('INFORMADO', undefined, 400);
  await custo('DESCONHECIDO', 100, 400);
  await custo('DOACAO', 100, 400);
  for (const invalido of [-1, 45.9, '4590']) await custo('INFORMADO', invalido, 400);
});
test('dez doses, perda de duas e estorno terminam em dez com três movimentos', async () => {
  const novo = await lote({ codigo: 'demo-1' });
  assert.deepEqual([novo.saldo, novo.codigo], [0, 'DEMO-1']);
  await mover(novo.id, 'ENTRADA', 10, 201, { quem: api.operador });
  const perda = await mover(novo.id, 'SAIDA', 2, 201, { quem: api.operador });
  assert.deepEqual([perda.quantidade, perda.variacao, perda.saldoApos], [2, -2, 8]);
  await estornar(perda.id, 403, { quem: api.operador });
  const e = await estornar(perda.id);
  assert.deepEqual([e.tipo, e.variacao, e.saldoApos, e.estornaId], ['ESTORNO', 2, 10, perda.id]);
  const l = await ler('/lotes/' + novo.id);
  assert.deepEqual([l.saldo, l.movimentos, l.entradas, l.saidas, l.divergente], [10, 3, 10, 0, false]);
  const { itens, total } = await ler(`/lotes/${novo.id}/movimentos`);
  assert.equal(total, 3);
  assert.deepEqual(
    itens.map((m: { tipo: string; saldoApos: number }) => [m.tipo, m.saldoApos]),
    [
      ['ESTORNO', 10],
      ['SAIDA', 8],
      ['ENTRADA', 10],
    ],
  );
  assert.deepEqual([itens[0].tipoOriginal, itens[1].estornadoPor], ['SAIDA', e.id]);
  assert.equal((await estornar(perda.id, 409)).codigo, 'JA_ESTORNADO');
  assert.equal((await estornar(e.id, 409)).codigo, 'ESTORNO_DE_ESTORNO');
  assert.equal(await totalMovimentos(novo.id), 3);
});
test('repetir a chave devolve o recibo e conteúdo diferente gera conflito', async () => {
  const { id } = await lote();
  const chave = randomUUID();
  const recibo = await mover(id, 'ENTRADA', 10, 201, { chave });
  assert.deepEqual(await mover(id, 'ENTRADA', 10, 201, { chave }), recibo);
  assert.equal((await mover(id, 'ENTRADA', 11, 409, { chave })).codigo, 'CHAVE_REUTILIZADA');
  await mover((await lote()).id, 'ENTRADA', 10, 409, { chave });
  const simultanea = randomUUID();
  const recibos = await Promise.all(
    [1, 2, 3, 4].map(() => mover(id, 'SAIDA', 3, 201, { chave: simultanea })),
  );
  for (const r of recibos) assert.deepEqual(r, recibos[0]);
  assert.deepEqual([recibos[0].saldoApos, await totalMovimentos(id)], [7, 2]);
  // Uma falha libera a chave para nova tentativa.
  const falhou = randomUUID();
  await mover(id, 'SAIDA', 8, 409, { chave: falhou });
  await mover(id, 'ENTRADA', 1);
  assert.equal((await mover(id, 'SAIDA', 8, 201, { chave: falhou })).saldoApos, 0);
  const e = randomUUID();
  const r = await estornar(recibos[0].id, 201, { chave: e });
  assert.deepEqual(await estornar(recibos[0].id, 201, { chave: e }), r);
  await comChave(`/lotes/${id}/movimentos`, { tipo: 'ENTRADA', quantidade: 1, motivo: 'x' }, 400, {
    chave: 'abc',
  });
  const semChave = await api.requisitar(`/lotes/${id}/movimentos`, 'POST', api.admin, {
    tipo: 'ENTRADA',
    quantidade: 1,
    motivo: 'x',
  });
  assert.equal(semChave.status, 400);
});
test('recusa saída sem saldo, quantidades inválidas e ajuste do operador', async () => {
  const id = await comLote(10);
  assert.equal((await mover(id, 'SAIDA', 11, 409)).codigo, 'SALDO_INSUFICIENTE');
  assert.equal(await totalMovimentos(id), 1);
  for (const q of [0, -1, 1.5, '2', null])
    assert.equal((await mover(id, 'ENTRADA', q, 400)).campo, 'quantidade');
  await mover(id, 'ESTORNO', 1, 400);
  for (const tipo of ['AJUSTE_ENTRADA', 'AJUSTE_SAIDA'])
    await mover(id, tipo, 1, 403, { quem: api.operador });
  await mover(id, 'ENTRADA', 1, 403, { quem: api.consulta });
  await mover(id, 'AJUSTE_SAIDA', 4);
  assert.equal((await mover(id, 'AJUSTE_ENTRADA', 1)).saldoApos, 7);
  // Estornar a entrada deixaria o saldo negativo.
  const { itens } = await ler(`/lotes/${id}/movimentos`);
  assert.equal((await estornar(itens[2].id, 409)).codigo, 'SALDO_INSUFICIENTE');
  await mover(randomUUID(), 'ENTRADA', 1, 404);
});
test('duas conexões disputam a última dose e só uma vence', async () => {
  for (let i = 0; i < 5; i++) {
    const id = await comLote(1);
    const r = await Promise.all(
      [api.admin, api.operador].map((quem) =>
        api.requisitar(
          `/lotes/${id}/movimentos`,
          'POST',
          quem,
          { tipo: 'SAIDA', quantidade: 1, motivo: 'Disputa' },
          { 'idempotency-key': randomUUID() },
        ),
      ),
    );
    assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
    assert.equal((await ler('/lotes/' + id)).saldo, 0);
  }
  // Uma conexão independente segura o lote e a API precisa esperar por ela.
  const id = await comLote(1);
  const outra = new Client({ connectionString: process.env.DATABASE_URL });
  await outra.connect();
  try {
    await outra.query('begin');
    await outra.query('update lotes set saldo = 0 where id = $1', [id]);
    await outra.query(
      `insert into movimentos(lote_id, tipo, variacao, saldo_apos, motivo, autor_id)
       select $1, 'SAIDA', -1, 0, 'Outra conexão', id from usuarios limit 1`,
      [id],
    );
    let respondeu = false;
    const disputa = mover(id, 'SAIDA', 1, 409).finally(() => (respondeu = true));
    await esperar(250);
    assert.equal(respondeu, false);
    await outra.query('commit');
    assert.equal((await disputa).codigo, 'SALDO_INSUFICIENTE');
  } finally {
    await outra.end();
  }
  const outro = await comLote(5);
  const [saida] = [await mover(outro, 'SAIDA', 2)];
  const estornos = await Promise.all(
    [1, 2, 3].map(() =>
      api.requisitar(
        `/movimentos/${saida.id}/estornar`,
        'POST',
        api.admin,
        { motivo: 'Devolução' },
        { 'idempotency-key': randomUUID() },
      ),
    ),
  );
  assert.deepEqual(estornos.map((x) => x.status).sort(), [201, 409, 409]);
  assert.equal((await ler('/lotes/' + outro)).saldo, 5);
});
test('metadados mudam com versão e o vínculo comercial trava após a entrada', async () => {
  const l = await lote();
  const outro = await criar('/touros', { nome: 'Vento', central: 'Central A', codigo: 'HOL-003' });
  const f2 = await criar('/fornecedores', { nome: 'Fornecedor dois' });
  const mudar = (dados: object, versao: number, status: number, quem = api.admin) =>
    api.enviar('/lotes/' + l.id, 'PATCH', { ...dados, versao, motivo: 'Conferência' }, status, quem);
  await mudar({ localizacao: 'Botijão 2' }, 1, 403, api.operador);
  assert.equal((await mudar({ saldo: 5 }, 1, 400)).campo, 'saldo');
  await mudar({}, 1, 400);
  await mudar({ custoCentavos: 100 }, 1, 400);
  await mudar({ touroId: outro.id, fornecedorId: f2.id }, 1, 200);
  await mudar({ touroId: randomUUID() }, 2, 400);
  await mover(l.id, 'ENTRADA', 1);
  for (const dados of [{ touroId: touro.id }, { fornecedorId: fornecedor.id }])
    assert.equal((await mudar(dados, 2, 409)).codigo, 'LOTE_COM_MOVIMENTO');
  await mudar(
    { localizacao: 'Botijão 2', touroId: outro.id, custoSituacao: 'INFORMADO', custoCentavos: 3000 },
    2,
    200,
  );
  assert.equal((await mudar({ localizacao: 'Botijão 3' }, 2, 409)).codigo, 'VERSAO_DESATUALIZADA');
  const d = await ler('/lotes/' + l.id);
  assert.deepEqual(
    [d.localizacao, d.custoCentavos, d.touro.nome, d.fornecedor.nome, d.saldo, d.versao],
    ['Botijão 2', 3000, 'Vento', 'Fornecedor dois', 1, 3],
  );
  assert.equal(d.correcoes[0].antes.localizacao, 'Botijão 1, caneca 2');
  const repetido = { touroId: outro.id, fornecedorId: f2.id, codigo: d.codigo.toLowerCase() };
  assert.equal((await lote(repetido, 409)).codigo, 'LOTE_EXISTENTE');
});
test('filtra lotes e soma doses por touro', async () => {
  const t = await criar('/touros', { nome: 'Farol', central: 'Central F', codigo: 'F1' });
  const f = await criar('/fornecedores', { nome: 'Fornecedor do Farol' });
  const [a, b] = [
    await lote({ touroId: t.id, fornecedorId: f.id }),
    await lote({ touroId: t.id }),
    await lote({ touroId: t.id }),
  ];
  await mover(a.id, 'ENTRADA', 7);
  await mover(b.id, 'ENTRADA', 5);
  const r = await ler('/lotes?touroId=' + t.id);
  assert.deepEqual([r.total, r.doses], [3, 12]);
  assert.equal((await ler(`/lotes?touroId=${t.id}&disponivel=true`)).total, 2);
  assert.equal((await ler('/lotes?fornecedorId=' + f.id)).itens[0].id, a.id);
  const [linha] = (await ler('/touros?busca=farol')).itens;
  assert.deepEqual([linha.lotes, linha.saldo, linha.origem], [3, 12, 'EXTERNO']);
  assert.equal((await ler('/fornecedores?busca=DO FAROL')).total, 1);
});
test('baixa de inseminação só é devolvida pelo fluxo próprio', async () => {
  const id = await comLote(3);
  const matriz = await api.criar({ brinco: 'I1', sexo: 'F' });
  const { movimento } = await comChave(
    '/inseminacoes',
    { matrizId: matriz.id, loteId: id, origem: 'ATUAL', data: '2026-01-10' },
    201,
  );
  assert.equal((await estornar(movimento.id, 409)).codigo, 'MOVIMENTO_DE_INSEMINACAO');
  assert.equal((await ler('/lotes/' + id)).saldo, 2);
});
test('todo saldo armazenado é igual à soma assinada dos movimentos', async () => {
  const { rows } = await api.base.banco.db.execute(sql`
    select l.id from lotes l left join movimentos m on m.lote_id = l.id
    group by l.id having l.saldo <> coalesce(sum(m.variacao), 0)`);
  assert.deepEqual(rows, []);
  const ultimos = await api.base.banco.db.execute(sql`
    select l.id from lotes l join lateral
      (select saldo_apos from movimentos m where m.lote_id = l.id order by ordem desc limit 1) u on true
    where u.saldo_apos <> l.saldo`);
  assert.deepEqual(ultimos.rows, []);
});
test('divergência bloqueia baixas até a conferência física', async () => {
  const id = await comLote(10);
  const conciliar = (contagem: number, status = 201, quem = api.admin) =>
    comChave(`/lotes/${id}/conciliar`, { contagem, motivo: 'Contagem no botijão' }, status, { quem });
  assert.equal((await conciliar(9, 409)).codigo, 'SEM_DIVERGENCIA');
  await api.base.banco.db.update(lotes).set({ saldo: 12 }).where(eq(lotes.id, id));
  const d = await ler('/lotes/' + id);
  assert.deepEqual([d.divergente, d.saldo, d.somaMovimentos], [true, 12, 10]);
  for (const tipo of ['SAIDA', 'AJUSTE_SAIDA'])
    assert.equal((await mover(id, tipo, 1, 409)).codigo, 'SALDO_DIVERGENTE');
  await conciliar(9, 403, api.operador);
  assert.deepEqual(await conciliar(9), { loteId: id, saldo: 9, saldoAnterior: 12, somaMovimentos: 10 });
  const { itens } = await ler(`/lotes/${id}/movimentos`);
  assert.deepEqual([itens[0].tipo, itens[0].variacao, itens[0].saldoApos], ['AJUSTE_SAIDA', -1, 9]);
  assert.equal((await mover(id, 'SAIDA', 1)).saldoApos, 8);
  // Se a contagem confirma o extrato, basta realinhar o saldo.
  await api.base.banco.db.update(lotes).set({ saldo: 20 }).where(eq(lotes.id, id));
  await conciliar(8);
  assert.equal(await totalMovimentos(id), 3);
  assert.equal((await ler('/lotes/' + id)).divergente, false);
});
