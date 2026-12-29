import { expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { validateSync } from 'class-validator';
import { NovoMovimento } from '../../src/modulos/estoque/dto';
import { MovimentacoesService } from '../../src/modulos/estoque/services/movimentacoes.service';
import type { Transacao } from '../../src/plataforma/banco';
import {
  admin,
  app,
  base,
  campo,
  certificado,
  cliente,
  escrever,
  ficha,
  leitura,
  ler,
  type Sessao,
} from '../helpers/suporte';

const intencao = (rota: string, dados: object, chave = randomUUID(), s = admin) =>
  escrever(rota, s, dados).set('Idempotency-Key', chave);
const movimento = (id: string, quantidade: number, tipo = 'SAIDA', chave = randomUUID(), s = admin) =>
  intencao('/lotes/' + id + '/movimentos', { tipo, quantidade, motivo: 'Conferência' }, chave, s);
const animal = async (brinco = '0047'): Promise<string> =>
  (await escrever('/animais', campo, { ...ficha, brinco }).expect(201)).body.id;
async function preparar(doses = 1) {
  const touro = { nome: 'Raio', central: 'Central A', codigo: 'HOL-1' };
  const touroId: string = (await escrever('/touros', campo, touro).expect(201)).body.id;
  const fornecedorId: string = (
    await escrever('/fornecedores', campo, { nome: 'Fazenda A' }).expect(201)
  ).body.id;
  const dados = {
    touroId,
    fornecedorId,
    codigo: 'L1',
    localizacao: 'Botijão',
    custoSituacao: 'DESCONHECIDO',
  };
  const lote = (await escrever('/lotes', campo, dados).expect(201)).body;
  expect(lote.saldo).toBe(0);
  const loteId: string = lote.id;
  if (doses) await movimento(loteId, doses, 'ENTRADA').expect(201);
  return { loteId, dados, touro };
}

const atual = (matrizId: string, loteId: string) => ({
  matrizId,
  loteId,
  origem: 'ATUAL',
  data: '2026-01-10',
});
const enviarAtual = (matrizId: string, loteId: string, chave = randomUUID(), s: Sessao = admin) =>
  intencao('/inseminacoes', atual(matrizId, loteId), chave, s);
async function lerEstadoDoLote(id: string) {
  const pool = base.banco.pool;
  const {
    rows: [{ saldo }],
  } = await pool.query('select saldo from lotes where id=$1', [id]);
  const { rows: extrato } = await pool.query(
    'select id,variacao,tipo from movimentos where lote_id=$1 order by ordem',
    [id],
  );
  const { rows: eventos } = await pool.query(
    `select i.id,i.matriz_id as matriz,m.id as "movimentoId" from inseminacoes i left join movimentos m on m.inseminacao_id=i.id and m.tipo='SAIDA' where i.lote_id=$1`,
    [id],
  );
  expect(extrato.reduce((n, m) => n + m.variacao, 0)).toBe(saldo);
  return { saldo, extrato, eventos, saidas: extrato.filter((m) => m.tipo === 'SAIDA') };
}
async function recibos(chaves: string[]) {
  return (
    await base.banco.pool.query(
      'select chave,resposta from chaves_idempotencia where chave=any($1::uuid[])',
      [chaves],
    )
  ).rows;
}
function barreira() {
  const pids = new Set<number>();
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const limite = setTimeout(liberar, 8000);
  return {
    pids,
    async chegar(tx: Transacao) {
      const { rows } = await tx.execute(sql`select pg_backend_pid() pid`);
      pids.add(Number(rows[0].pid));
      if (pids.size === 2) {
        clearTimeout(limite);
        liberar();
      }
      await espera;
      expect(pids.size).toBe(2);
    },
  };
}

test('S5-02 a S5-05 P0/P1 | chaves comerciais, referências e filtro por fornecedor', async () => {
  const { loteId, dados, touro } = await preparar(0);
  await escrever('/touros', admin, { ...touro, nome: 'Outro' }).expect(409);
  const fornecedorId = (await escrever('/fornecedores', admin, { nome: 'Fazenda B' }).expect(201)).body
    .id;
  for (const campo of ['touroId', 'fornecedorId'])
    await escrever('/lotes', admin, { ...dados, [campo]: randomUUID() }).expect(400);
  await escrever('/lotes', admin, dados).expect(409);
  await escrever('/lotes', admin, { ...dados, fornecedorId }).expect(201);
  expect((await ler('/lotes', admin)).body.total).toBe(2);
  expect((await ler('/lotes?fornecedorId=' + dados.fornecedorId, admin)).body).toMatchObject({
    total: 1,
    itens: [{ id: loteId, touro: { id: dados.touroId } }],
  });
});
test('S5-10 P0 | apenas quantidades inteiras positivas', () => {
  for (const quantidade of [0, -1, 1.5, 1]) {
    const dto = Object.assign(new NovoMovimento(), { quantidade, tipo: 'SAIDA', motivo: 'Contagem' });
    expect(validateSync(dto).map((e) => e.property)).toEqual(quantidade === 1 ? [] : ['quantidade']);
  }
});
test('S5-11 a S5-13, S5-16 P0 | mesma chave, saldo exato e ajustes', async () => {
  const { loteId } = await preparar(0);
  const chave = randomUUID();
  const entrada = () => movimento(loteId, 10, 'ENTRADA', chave).expect(201);
  expect((await entrada()).body).toEqual((await entrada()).body);
  await movimento(loteId, 12, 'ENTRADA', chave).expect(409);
  await movimento(loteId, 1, 'AJUSTE_ENTRADA', randomUUID(), campo).expect(403);
  await intencao('/lotes/' + loteId + '/movimentos', { tipo: 'AJUSTE_ENTRADA', quantidade: 1 }).expect(
    400,
  );
  await movimento(loteId, 11).expect(409);
  expect((await lerEstadoDoLote(loteId)).extrato).toHaveLength(1);
  await movimento(loteId, 10).expect(201);
  expect((await lerEstadoDoLote(loteId)).saldo).toBe(0);
});
test('S5-14 P0 | duas conexões disputam a saída avulsa', async () => {
  const { loteId } = await preparar();
  const lotes = app.get(MovimentacoesService),
    original = lotes.movimentar.bind(lotes),
    b = barreira();
  jest.spyOn(lotes, 'movimentar').mockImplementation(async (tx, ...args) => {
    await b.chegar(tx);
    return original(tx, ...args);
  });
  const r = await Promise.all([admin, campo].map((s) => movimento(loteId, 1, 'SAIDA', randomUUID(), s)));
  expect(b.pids.size).toBe(2);
  expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  const final = await lerEstadoDoLote(loteId);
  expect(final.saldo).toBe(0);
  expect(final.saidas).toHaveLength(1);
});
test('S6-02, S6-03, S6-08 e S8-13 P0 | origem, sessão, perfil e inventário', async () => {
  const { loteId } = await preparar(),
    matrizId = await animal();
  const historico = { matrizId, origem: 'HISTORICO', data: '2025-12-10' };
  await cliente.post('/inseminacoes').ca(certificado).send(atual(matrizId, loteId)).expect(401);
  await enviarAtual(matrizId, loteId, randomUUID(), leitura).expect(403);
  await intencao('/inseminacoes', { ...atual(matrizId, loteId), loteId: undefined }).expect(400);
  await intencao('/inseminacoes', historico).expect(400);
  expect((await ler('/inseminacoes', admin)).body.total).toBe(0);
  await intencao('/inseminacoes', { ...historico, referencia: 'Caderno anterior à abertura' }).expect(
    201,
  );
  expect((await ler('/inseminacoes', admin)).body.itens).toMatchObject([
    { matriz: { id: matrizId }, data: historico.data, origem: historico.origem },
  ]);
  const estado = await lerEstadoDoLote(loteId);
  expect(estado.saldo).toBe(1);
  expect(estado.extrato).toHaveLength(1);
});
test.each([0, 1])('S6-04 P0 | lote vazio ou inativo, saldo %i', async (doses) => {
  const { loteId } = await preparar(doses),
    id = await animal(),
    chave = randomUUID();
  if (doses)
    await escrever(
      '/lotes/' + loteId,
      admin,
      { versao: 1, ativo: false, motivo: 'Suspenso' },
      'patch',
    ).expect(200);
  expect((await ler('/lotes?disponivel=true', campo)).body.total).toBe(0);
  await enviarAtual(id, loteId, chave).expect(409);
  expect(await lerEstadoDoLote(loteId)).toMatchObject({ saldo: doses, saidas: [], eventos: [] });
  expect(await recibos([chave])).toEqual([]);
});
test('S6-05 P0 | falha após baixa antes do evento, rollback e mesma chave', async () => {
  const { loteId } = await preparar(),
    id = await animal(),
    chave = randomUUID();
  const lotes = app.get(MovimentacoesService),
    original = lotes.movimentar.bind(lotes);
  let durante: unknown;
  jest.spyOn(lotes, 'movimentar').mockImplementationOnce(async (tx, ...args) => {
    await original(tx, ...args);
    durante = (
      await tx.execute(
        sql`select saldo,(select count(*)::int from inseminacoes) eventos,(select count(*)::int from movimentos where tipo='SAIDA') saidas from lotes where id=${loteId}`,
      )
    ).rows;
    throw new Error('Falha controlada após baixa');
  });
  await enviarAtual(id, loteId, chave).expect(500);
  expect(durante).toEqual([{ saldo: 0, eventos: 0, saidas: 1 }]);
  expect(await lerEstadoDoLote(loteId)).toMatchObject({ saldo: 1, saidas: [], eventos: [] });
  expect(await recibos([chave])).toEqual([]);
  await enviarAtual(id, loteId, chave).expect(201);
  expect((await lerEstadoDoLote(loteId)).eventos).toHaveLength(1);
});
test('S6-01 e S6-06 P0 | resposta perdida recupera a mesma inseminação e baixa', async () => {
  const { loteId, dados } = await preparar(),
    id = await animal(),
    chave = randomUUID();
  await enviarAtual(id, loteId, chave).expect(201);
  const antes = await lerEstadoDoLote(loteId);
  const { body } = await enviarAtual(id, loteId, chave).expect(201);
  expect(body).toMatchObject({
    id: antes.eventos[0].id,
    touroId: dados.touroId,
    movimento: { id: antes.saidas[0].id },
  });
  expect(antes.saldo).toBe(0);
  expect(antes.eventos).toHaveLength(1);
  expect(antes.saidas).toHaveLength(1);
  expect(await lerEstadoDoLote(loteId)).toEqual(antes);
});
test('S6-07 P0 | matrizes distintas, duas conexões e uma dose', async () => {
  const { loteId } = await preparar(),
    ids = [await animal(), await animal('0052')],
    chaves = [randomUUID(), randomUUID()];
  expect((await lerEstadoDoLote(loteId)).saldo).toBe(1);
  const lotes = app.get(MovimentacoesService),
    original = lotes.reservar.bind(lotes),
    b = barreira();
  jest.spyOn(lotes, 'reservar').mockImplementation(async (tx, id) => {
    await b.chegar(tx);
    return original(tx, id);
  });
  const respostas = await Promise.all([
    enviarAtual(ids[0], loteId, chaves[0], admin),
    enviarAtual(ids[1], loteId, chaves[1], campo),
  ]);
  expect(b.pids.size).toBe(2);
  expect(respostas.map((r) => r.status).sort()).toEqual([201, 409]);
  const final = await lerEstadoDoLote(loteId),
    i = respostas.findIndex((r) => r.status === 201);
  expect(final.saldo).toBe(0);
  expect(final.saidas).toHaveLength(1);
  expect(final.eventos).toEqual([
    { id: respostas[i].body.id, matriz: ids[i], movimentoId: final.saidas[0].id },
  ]);
  expect(await recibos(chaves)).toEqual([{ chave: chaves[i], resposta: respostas[i].body }]);
});
test('S6-09, S6-10 e S6-14 | datas e retificação sem apagar o resultado', async () => {
  const { loteId } = await preparar(),
    maeId = await animal(),
    outra = await animal('0052'),
    cria = await animal('0089');
  const id = (await enviarAtual(maeId, loteId).expect(201)).body.id;
  const rota = '/inseminacoes/' + id + '/resultados';
  const dados = { data: '2026-01-09', resultado: 'INCONCLUSIVO', responsavel: 'Equipe' };
  await escrever(rota, campo, dados).expect(400);
  await escrever('/partos', campo, { maeId, data: dados.data, inseminacaoId: id }).expect(400);
  await escrever('/partos', campo, {
    maeId: outra,
    data: '2026-10-10',
    inseminacaoId: id,
    criaIds: [cria],
  }).expect(409);
  expect((await ler('/animais/' + cria, admin)).body.maeId).toBeNull();
  const a = (await escrever(rota, campo, { ...dados, data: '2026-02-10' }).expect(201)).body;
  const b = (
    await escrever(rota, campo, { ...dados, data: '2026-03-10', resultado: 'PRENHE' }).expect(201)
  ).body;
  const ajuste = { ...dados, data: b.data, resultado: 'VAZIA', retificaId: b.id };
  await escrever(rota, campo, ajuste).expect(403);
  await escrever(rota, admin, { ...ajuste, retificaId: randomUUID() }).expect(400);
  const c = (await escrever(rota, admin, ajuste).expect(201)).body;
  expect(c.retificaId).toBe(b.id);
  await escrever(rota, admin, ajuste).expect(409);
  expect((await ler('/inseminacoes/' + id, admin)).body.resultados).toMatchObject(
    [a, b, c].map(({ id, retificaId }) => ({ id, retificaId })),
  );
});

test('S5-01 P0 | pai externo existente é o mesmo animal no catálogo', async () => {
  const id = await animal();
  const {
    rows: [pai],
  } = await base.banco.pool.query(
    "insert into animais(origem,sexo,nome) values ('EXTERNO','M','Raio') returning id",
  );
  await escrever(
    '/animais/' + id + '/filiacao',
    admin,
    { paiId: pai.id, maeId: null, versao: 1, fonte: 'Origem' },
    'put',
  ).expect(200);
  const dados = { animalId: pai.id, central: 'Central', codigo: 'T1' };
  expect((await escrever('/touros', admin, dados).expect(201)).body.animalId).toBe(pai.id);
  expect((await ler('/animais', admin)).body.total).toBe(1);
  expect((await ler('/animais?origem=EXTERNO', admin)).body.itens).toMatchObject([{ id: pai.id }]);
});
test('S5-07 e S5-08 P0 | saldo e vínculo comercial protegidos', async () => {
  const { loteId, dados } = await preparar(0);
  const alterar = (v: object) =>
    escrever('/lotes/' + loteId, admin, { versao: 1, motivo: 'Conferência', ...v }, 'patch');
  await alterar({ saldo: 5 }).expect(400);
  await movimento(loteId, 1, 'ENTRADA').expect(201);
  for (const campo of ['touroId', 'fornecedorId']) {
    expect((await alterar({ [campo]: randomUUID() }).expect(409)).body.codigo).toBe(
      'LOTE_COM_MOVIMENTO',
    );
  }
  expect((await ler('/lotes/' + loteId, admin)).body).toMatchObject({
    saldo: 1,
    touro: { id: dados.touroId },
    fornecedor: { id: dados.fornecedorId },
  });
});
test('S5-09 e S5-15 P0 | estorno único, sem estorno do inverso', async () => {
  const { loteId } = await preparar(10);
  const saida = await movimento(loteId, 2).expect(201);
  const estornar = (id: string) =>
    intencao('/movimentos/' + id + '/estornar', { motivo: 'Erro na perda' });
  const inverso = await estornar(saida.body.id).expect(201);
  await estornar(saida.body.id).expect(409);
  await estornar(inverso.body.id).expect(409);
  const estado = await lerEstadoDoLote(loteId);
  expect(estado.saldo).toBe(10);
  expect(estado.extrato.map((m) => m.variacao)).toEqual([10, -2, 2]);
  const { body } = await ler('/lotes/' + loteId + '/movimentos', admin);
  expect(body.itens.map((m: { saldoApos: number }) => m.saldoApos)).toEqual([10, 8, 10]);
});
test.each([false, true])('S6-11 a S6-13 P0 | cancelar, dose usada %s', async (doseUsada) => {
  const { loteId } = await preparar(),
    id = await animal();
  const evento = (await enviarAtual(id, loteId).expect(201)).body;
  const motivo = 'Erro de digitação';
  const avulso = await intencao('/movimentos/' + evento.movimento.id + '/estornar', { motivo }).expect(
    409,
  );
  expect(avulso.body.codigo).toBe('MOVIMENTO_DE_INSEMINACAO');
  expect((await lerEstadoDoLote(loteId)).saldo).toBe(0);
  const rota = '/inseminacoes/' + evento.id;
  const cancelar = () => escrever(rota + '/cancelar', admin, { doseUsada, motivo });
  await cancelar().expect(200);
  await cancelar().expect(409);
  const final = await lerEstadoDoLote(loteId);
  expect(final.saldo).toBe(doseUsada ? 0 : 1);
  expect(final.extrato).toHaveLength(doseUsada ? 2 : 3);
  expect((await ler(rota, campo)).body).toMatchObject({
    canceladaEm: expect.any(String),
    doseUsada,
    cancelamentoMotivo: motivo,
  });
});
test('S6-15 P0 | parto gemelar não infere pai e não aceita cria já vinculada', async () => {
  const [maeId, outra, a, b] = await Promise.all(['M1', 'M2', 'A', 'B'].map(animal));
  const data = '2026-10-10';
  await escrever('/partos', campo, { maeId, data, criaIds: [a, b] }).expect(201);
  await escrever('/partos', campo, { maeId: outra, data, criaIds: [b] }).expect(409);
  for (const cria of [a, b])
    expect((await ler('/animais/' + cria, admin)).body).toMatchObject({ maeId, paiId: null });
  expect((await ler('/partos', admin)).body.total).toBe(1);
});
test('S6-16 P1 | data do fato e UUID em caso de empate', async () => {
  const matrizId = await animal();
  const eventos = [];
  for (const [data, referencia] of [
    ['2026-01-10', 'Novo'],
    ['2025-01-01', 'Antigo'],
    ['2026-01-10', 'Segundo'],
  ]) {
    const r = await intencao('/inseminacoes', {
      origem: 'HISTORICO',
      matrizId,
      data,
      referencia,
    }).expect(201);
    eventos.push({ id: r.body.id as string, data });
  }
  const { body } = await ler('/animais/' + matrizId + '/historico', admin).expect(200);
  const itens = body.itens.filter((i: { origem: string }) => i.origem === 'INSEMINACAO');
  expect(itens).toMatchObject(
    eventos.sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id)),
  );
});
