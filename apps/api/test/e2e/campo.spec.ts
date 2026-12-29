import { expect, jest, test } from '@jest/globals';
import {
  admin,
  base,
  campo,
  cartoes,
  escrever,
  ficha,
  ler,
  entrar,
  administrador,
  cliente,
  certificado,
} from '../helpers/suporte';
import { origem } from '../../src/plataforma/config';
import { animais } from '../../src/plataforma/schema';
import * as tempo from '../../src/plataforma/tempo';
import { limiteLinhas } from '../../src/modulos/importacao/csv';

const nova = async (brinco = '0047'): Promise<string> =>
  (await escrever('/animais', campo, { ...ficha, brinco }).expect(201)).body.id;
const total = () => base.banco.db.$count(animais);
test('S2-09 e S2-10 P0 | só a versão vencedora altera o nome', async () => {
  const id = await nova(),
    rota = '/animais/' + id;
  const antes = (await ler(rota, admin)).body;
  const r = await Promise.all(
    ['Flor', 'Lua'].map((nome) =>
      escrever(rota, admin, { nome, versao: 1, motivo: 'Conferência' }, 'patch'),
    ),
  );
  expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  const nome = r[0].status === 200 ? 'Flor' : 'Lua';
  expect((await ler(rota, admin)).body).toEqual({ ...antes, versao: 2, nome });
});
test('S2-11 e S2-12 P0 | reserva do brinco e reativação', async () => {
  const id = await nova(),
    rota = '/animais/' + id;
  await escrever(rota + '/arquivar', admin, { motivo: 'Venda', versao: 1 }).expect(200);
  expect((await ler('/animais', campo)).body.total).toBe(0);
  expect((await ler('/animais?situacao=arquivados', campo)).body.itens).toMatchObject([{ id }]);
  await escrever('/animais', campo, ficha).expect(409);
  await escrever(rota + '/reativar', admin, { brinco: '0047', versao: 2, motivo: 'Retorno' }).expect(
    200,
  );
  expect((await ler('/animais', campo)).body.itens).toMatchObject([{ id, versao: 3 }]);
});
test('S2-13 e S2-14 P1 | paginação estável e ordenação restrita', async () => {
  await base.banco.db
    .insert(animais)
    .values(Array.from({ length: 200 }, (_, i) => ({ brinco: String(i + 1).padStart(4, '0') })));
  await escrever('/touros', campo, { central: 'Central', nome: 'Raio', codigo: 'T1' }).expect(201);
  const ids = new Set<string>();
  for (let p = 1; p <= 8; p++) {
    const { body } = await ler('/animais?limite=25&pagina=' + p, campo).expect(200);
    expect(body.total).toBe(200);
    expect(body.itens).toHaveLength(25);
    for (const a of body.itens) {
      expect(a.origem).toBe('REBANHO');
      ids.add(a.id);
    }
  }
  expect(ids.size).toBe(200);
  expect((await ler('/animais?limite=100', admin)).body.itens).toHaveLength(100);
  for (const q of ['limite=101', 'ordenar=senha']) await ler('/animais?' + q, admin).expect(400);
});
const cab = 'brinco;nome;sexo;nascimento\n';
const conteudo = cab + '0047;São José;F;\n0052;"Flor; do Campo";F;\n';
const previa = (csv: string) =>
  cliente
    .post('/importacoes?arquivo=animais.csv')
    .ca(certificado)
    .set('Origin', origem)
    .set('Cookie', admin.cookie)
    .set('X-CSRF-Token', admin.csrf)
    .set('Content-Type', 'text/csv')
    .send(Buffer.from(csv));
const confirmar = (id: string, s = admin) => escrever('/importacoes/' + id + '/confirmar', s, {});
test('S3-01 a S3-03 e S3-11 | modelo, duas linhas UTF-8 e confirmações concorrentes', async () => {
  const modelo = await ler('/importacoes/modelo', admin).expect(200);
  expect(modelo.text.replace(/^\uFEFF/, '')).toMatch(/^brinco;nome;sexo;nascimento/);
  expect((await previa(modelo.text).expect(201)).body.validas).toBe(1);
  const { body: p } = await previa(conteudo).expect(201);
  expect((await ler('/importacoes/' + p.id, admin)).body.validas).toBe(2);
  expect(await total()).toBe(0);
  const [a, b] = await Promise.all([confirmar(p.id).expect(200), confirmar(p.id).expect(200)]);
  expect(a.body).toEqual(b.body);
  expect(a.body.situacao).toBe('CONFIRMADA');
  expect(
    await base.banco.db
      .select({ brinco: animais.brinco, nome: animais.nome })
      .from(animais)
      .orderBy(animais.brinco),
  ).toEqual([
    { brinco: '0047', nome: 'São José' },
    { brinco: '0052', nome: 'Flor; do Campo' },
  ]);
});
test('S3-04 e S3-05 P0 | repetição nas linhas 2 e 4 e conflito com cadastro', async () => {
  const { body: p } = await previa(conteudo + '0047;Outra;F;\n').expect(201);
  expect(
    p.linhas.filter((l: { erros: unknown[] }) => l.erros.length).map((l: { linha: number }) => l.linha),
  ).toEqual([2, 4]);
  await confirmar(p.id).expect(409);
  expect(await total()).toBe(0);
  const id = await nova();
  const outro = await previa(conteudo + '0053;Outra;F;\n').expect(201);
  await confirmar(outro.body.id).expect(409);
  expect(await total()).toBe(1);
  expect((await ler('/animais/' + id, campo)).body).toMatchObject({ ...ficha, versao: 1 });
});
test('S3-06 e S3-07 P1 | cabeçalho, calendário e limite de linhas', async () => {
  expect((await previa('nome;sexo;nascimento\nFlor;F;').expect(400)).body.mensagem).toMatch(
    /cabeçalho.*brinco/i,
  );
  expect((await previa(cab + '0047;Flor;F;2026-02-30').expect(201)).body.linhas).toMatchObject([
    { linha: 2, erros: [{ campo: 'nascimento' }] },
  ]);
  const max = cab + Array.from({ length: limiteLinhas }, (_, i) => 'A' + i + ';;;\n').join('');
  expect((await previa(max).expect(201)).body.validas).toBe(limiteLinhas);
  await previa(max + 'B;;;\n').expect(400);
  expect(await total()).toBe(0);
});
test('S3-09 e S3-10 P0 | acesso privado, perfil e expiração', async () => {
  const { body: p } = await previa(conteudo).expect(201);
  await escrever('/usuarios', admin, { ...administrador, email: 'segundo@example.test' }).expect(201);
  const outro = await entrar('segundo@example.test');
  await confirmar(p.id, campo).expect(403);
  const r = await ler('/importacoes/' + p.id, outro).expect(404);
  expect(r.text).not.toContain('São José');
  await base.banco.pool.query("update importacoes set expira_em=now()-interval '1 second' where id=$1", [
    p.id,
  ]);
  expect((await confirmar(p.id).expect(409)).body.codigo).toBe('PREVIA_EXPIRADA');
  expect(await total()).toBe(0);
});
test('S3-12 P0 | brinco criado antes da confirmação bloqueia todas as linhas', async () => {
  const { body: p } = await previa(conteudo).expect(201);
  await nova();
  await confirmar(p.id).expect(409);
  expect(await total()).toBe(1);
});
test('S4-01 e S4-02 P0 | fim exclusivo e nova lactação adjacente', async () => {
  const id = await nova(),
    rota = '/animais/' + id + '/lactacoes';
  await escrever(rota, campo, { inicio: '2026-01-01', fim: '2026-01-10' }).expect(201);
  const dia = jest.spyOn(tempo, 'dataNaFazenda');
  for (const d of ['01', '09', '10']) {
    dia.mockReturnValue('2026-01-' + d);
    expect((await ler('/animais?lactacao=DOCUMENTADA', admin)).body.total).toBe(d === '10' ? 0 : 1);
  }
  await escrever(rota, campo, { inicio: '2026-01-10' }).expect(201);
  await escrever(rota, campo, { inicio: '2026-01-09', fim: '2026-01-10' }).expect(409);
});
test('S4-03 e S4-04 P0 | intervalo inválido e abertura concorrente', async () => {
  const rota = '/animais/' + (await nova()) + '/lactacoes';
  const inicio = '2026-01-10';
  for (const fim of [inicio, '2026-01-09']) await escrever(rota, campo, { inicio, fim }).expect(400);
  const r = await Promise.all([admin, campo].map((s) => escrever(rota, s, { inicio })));
  expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  expect((await base.banco.pool.query('select inicio::text,fim from lactacoes')).rows).toEqual([
    { inicio, fim: null },
  ]);
});
const periodo = '?de=2026-01-10&ate=2026-01-12';
const medicao = (litros: string, dia = '10') => ({ litros, data: '2026-01-' + dia, origem: 'Caderno' });
test('S4-06 e S4-07 P0 | zero, negativo e duplicação diária', async () => {
  const rota = '/animais/' + (await nova()) + '/producoes';
  await escrever(rota, campo, medicao('0')).expect(201);
  await escrever(rota, campo, medicao('-1', '11')).expect(400);
  await escrever(rota, campo, medicao('25')).expect(409);
  expect((await ler(rota + periodo, admin)).body.itens).toMatchObject([{ litros: '0.00' }]);
});
test.each([false, true])(
  'S4-09 a S4-12, S7-11 e S8-14 P0 | leite, tanque, painel e auditoria, zero %s',
  async (zero) => {
    const rota = '/animais/' + (await nova()) + '/producoes';
    const { body: a } = await escrever(rota, campo, medicao('25.50')).expect(201);
    await escrever(rota, campo, medicao('27.00', '12')).expect(201);
    if (zero) await escrever(rota, campo, medicao('0', '11')).expect(201);
    await escrever('/tanque', campo, medicao('500')).expect(201);
    const somar = async (rota: string) => (await ler(rota + periodo, admin).expect(200)).body;
    expect(await somar(rota)).toMatchObject({
      totalLitros: '52.50',
      mediaLitros: zero ? '17.5' : '26.25',
      diasMedidos: zero ? 3 : 2,
    });
    expect((await somar('/tanque')).totalLitros).toBe('500.00');
    expect(cartoes(await somar('/painel'))).toMatchObject({
      LEITE_INDIVIDUAL: '52.50',
      TANQUE: '500.00',
    });
    const motivo = 'Régua conferida';
    await escrever('/producoes/' + a.id, admin, { litros: '26.50', motivo, versao: 1 }, 'patch').expect(
      200,
    );
    expect((await somar(rota)).totalLitros).toBe('53.50');
    expect(cartoes(await somar('/painel'))).toMatchObject({
      LEITE_INDIVIDUAL: '53.50',
      TANQUE: '500.00',
    });
    expect(
      (await ler('/auditoria?entidade=producoes&entidadeId=' + a.id + '&autorId=' + admin.id, admin))
        .body.itens,
    ).toMatchObject([
      {
        motivo,
        acao: 'CORRECAO',
        detalhes: { antes: { litros: '25.50' }, depois: { litros: '26.50' } },
      },
    ]);
  },
);
test('S4-13 P0 | conflito mantém a primeira correção do tanque', async () => {
  const a = (await escrever('/tanque', campo, medicao('500')).expect(201)).body;
  const mudar = (litros: string) =>
    escrever('/tanque/' + a.id, admin, { litros, versao: 1, motivo: 'Releitura' }, 'patch');
  await mudar('510').expect(200);
  await mudar('520').expect(409);
  expect((await ler('/tanque' + periodo, campo)).body.totalLitros).toBe('510.00');
});

const filiar = (id: string, maeId: string) =>
  escrever(
    '/animais/' + id + '/filiacao',
    admin,
    { maeId, paiId: null, fonte: 'Livro de nascimentos', versao: 1 },
    'put',
  );
const ascender = async (id: string) =>
  (await ler('/animais/' + id + '/ancestrais', campo).expect(200)).body;
test('S3-13 e S3-15 | a tentativa de ciclo preserva mãe, avó e fonte', async () => {
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(nova));
  const vinculo = await filiar(b, a).expect(200);
  expect(vinculo.body).toMatchObject({ paiId: null, maeId: a, filiacaoFonte: 'Livro de nascimentos' });
  await filiar(c, b).expect(200);
  const antes = await ascender(c);
  expect(antes).toMatchObject({ pai: null, mae: { id: b, mae: { id: a } } });
  await filiar(a, c).expect(409);
  expect(await ascender(c)).toEqual(antes);
  expect((await ascender(a)).mae).toBeNull();
});
test('S3-16 P0 | filiação recíproca concorrente termina sem ciclo', async () => {
  const a = await nova('A'),
    b = await nova('B');
  const r = await Promise.all([filiar(a, b), filiar(b, a)]);
  expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
  const [filha, mae] = r[0].status === 200 ? [a, b] : [b, a];
  expect((await ascender(filha)).mae).toMatchObject({ id: mae, mae: null, pai: null });
  expect((await ascender(mae)).mae).toBeNull();
});
test('S4-14 e S4-15 | observação sem diagnóstico, correção com rastro', async () => {
  const id = await nova(),
    outra = await nova('0052');
  const rota = '/animais/' + id + '/ocorrencias';
  const corpo = {
    tipo: 'OBSERVACAO',
    data: '2026-01-10',
    descricao: 'Mancando, lado esquerdo',
    responsavel: 'Campo',
  };
  const o = (await escrever(rota, campo, corpo).expect(201)).body;
  expect((await ler(rota, campo)).body.itens).toMatchObject([{ ...corpo, categoria: null }]);
  expect((await ler('/animais/' + outra + '/ocorrencias', campo)).body.total).toBe(0);
  const corrigir = (motivo?: string) =>
    escrever(
      '/ocorrencias/' + o.id,
      admin,
      { descricao: 'Mancando, lado direito', versao: 1, motivo },
      'patch',
    );
  await corrigir().expect(400);
  await corrigir('Lado conferido').expect(200);
  expect((await ler(rota, campo)).body.itens).toMatchObject([
    {
      tipo: 'OBSERVACAO',
      versao: 2,
      correcoes: [{ motivo: 'Lado conferido', antes: { descricao: corpo.descricao } }],
    },
  ]);
});
