import 'reflect-metadata';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'csv-parse/sync';
import { desc, eq, sql } from 'drizzle-orm';
import {
  animais,
  auditoria,
  coletasTanque,
  inseminacoes,
  lactacoes,
  lactacoesPendentes,
  lotes,
  partos,
  producoes,
  usuarios,
} from '../../src/plataforma/schema';
import { dataNaFazenda, somarDias } from '../../src/plataforma/tempo';
import { prepararApi, type Api } from '../helpers/api';
import type { Credencial } from '../helpers/cliente';

let api: Api;
const hoje = dataNaFazenda();
const dia = (n: number) => somarDias(hoje, -n);
const ids: Record<string, string> = {};
type Total = { campo: string; valor: number | string | null };
type Cartao = {
  codigo: string;
  valor: number | string | null;
  cobertura: Total[];
  registros: { tipo: string; filtros: Record<string, string> };
};
const ler = (rota: string, status = 200, quem: Credencial = api.consulta) =>
  api.enviar(rota, 'GET', undefined, status, quem);
const valores = (totais: Total[]) => Object.fromEntries(totais.map((t) => [t.campo, t.valor]));
async function csv(rota: string, quem: Credencial = api.admin) {
  const r = await api.requisitar(rota, 'GET', quem);
  assert.equal(r.status, 200);
  const texto = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await r.arrayBuffer());
  assert.equal(texto[0], '\uFEFF');
  const [cabecalho, ...linhas] = parse(texto.slice(1), { delimiter: ';' }) as string[][];
  assert.equal(Number(r.headers.get('x-total-linhas')), linhas.length);
  return { texto, cabecalho, linhas, resposta: r };
}

before(async () => {
  api = await prepararApi();
  const { db } = api.base.banco;
  const [{ id: autorId }] = await db.select().from(usuarios).limit(1);
  const fichas = await db
    .insert(animais)
    .values([
      { brinco: '0007', nome: 'Flor; "a bela", São João', sexo: 'F' },
      { brinco: '0012', nome: '=SOMA(A1:A9)', sexo: 'F', nascimento: '2020-02-29' },
      { brinco: '0100', nome: '+55 11', sexo: 'F' },
      { brinco: '-3', nome: '@cmd', sexo: 'M' },
      { brinco: '0200', nome: null, sexo: null },
      { brinco: '0300', nome: 'Vendida', sexo: 'F', arquivado: true },
      { origem: 'EXTERNO', nome: 'Avó de fora', sexo: 'F' },
      { origem: 'EXTERNO', nome: 'Trovão', sexo: 'M' },
    ])
    .returning();
  for (const a of fichas) ids[a.brinco ?? a.nome!] = a.id;
  await db
    .update(animais)
    .set({ maeId: ids['0007'], paiId: ids['Trovão'], filiacaoFonte: 'Caderno', filiacaoEm: new Date() })
    .where(eq(animais.id, ids['0012']));
  await db.insert(lactacoes).values([
    { animalId: ids['0007'], inicio: dia(400), fim: dia(100) },
    { animalId: ids['0007'], inicio: dia(20) },
    { animalId: ids['0012'], inicio: dia(300), fim: hoje }, // O fim é exclusivo. Hoje já está fora.
    { animalId: ids['0200'], inicio: dia(5) },
    { animalId: ids['0300'], inicio: dia(5) },
  ]);
  await db
    .insert(lactacoesPendentes)
    .values({ animalId: ids['0100'], informadaEm: dia(3), fonte: 'Quadro' });
  const leite = (brinco: string, atras: number, litros: string) => ({
    animalId: ids[brinco],
    data: dia(atras),
    litros,
    origem: 'Caderno',
    autorId,
  });
  await db
    .insert(producoes)
    .values([
      leite('0007', 0, '20.10'),
      leite('0007', 1, '0.20'),
      leite('0007', 6, '10.05'),
      leite('0007', 7, '99.00'),
      leite('0012', 1, '0.00'),
      leite('0300', 6, '5.00'),
    ]);
  await db.insert(coletasTanque).values([
    { data: hoje, litros: '1000.10', origem: 'Régua', autorId },
    { data: dia(6), litros: '900.20', origem: 'Régua', autorId },
    { data: dia(7), litros: '1.00', origem: 'Régua', autorId },
  ]);
  const criar = (rota: string, corpo: object) => api.enviar(rota, 'POST', corpo, 201);
  const mover = async (loteId: string, tipo: string, quantidade: number) => {
    const r = await api.requisitar(
      `/lotes/${loteId}/movimentos`,
      'POST',
      api.admin,
      { tipo, quantidade, motivo: 'Teste' },
      { 'idempotency-key': crypto.randomUUID() },
    );
    assert.equal(r.status, 201);
  };
  const fornecedor = await criar('/fornecedores', { nome: 'Central; fictícia' });
  const touro = await criar('/touros', { animalId: ids['Trovão'], central: 'A', codigo: '001' });
  const lote = (codigo: string, custo: object) =>
    criar('/lotes', {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo,
      localizacao: 'Botijão 1',
      ...custo,
    });
  const a = await lote('0001', { custoSituacao: 'INFORMADO', custoCentavos: 12345 });
  const b = await lote('0002', { custoSituacao: 'DOACAO' });
  await lote('0003', { custoSituacao: 'DESCONHECIDO' });
  ids.lote = a.id;
  await mover(a.id, 'ENTRADA', 10);
  await mover(a.id, 'SAIDA', 3);
  await mover(b.id, 'ENTRADA', 5);
  const eventos = await db
    .insert(inseminacoes)
    .values([
      { matrizId: ids['0007'], origem: 'HISTORICO', data: null, referencia: 'Caderno', autorId },
      { matrizId: ids['0007'], origem: 'HISTORICO', data: dia(30), referencia: 'Caderno', autorId },
      {
        matrizId: ids['0012'],
        origem: 'HISTORICO',
        data: dia(10),
        referencia: 'Caderno',
        touroId: touro.id,
        autorId,
        canceladaEm: new Date(),
        canceladaPor: autorId,
        cancelamentoMotivo: 'Animal errado',
      },
    ])
    .returning();
  await criar(`/inseminacoes/${eventos[1].id}/resultados`, {
    data: dia(5),
    resultado: 'VAZIA',
    responsavel: 'Equipe',
  });
  await db.insert(partos).values({ maeId: ids['0007'], data: dia(20), paiConfirmado: false, autorId });
});
after(() => api?.fechar());

test('o painel confere com a conta manual e cada cartão leva à lista que forma o total', async () => {
  const painel = await ler(`/painel?de=${dia(6)}&ate=${hoje}`);
  assert.equal(painel.referencia, hoje);
  assert.deepEqual(painel.periodo, { de: dia(6), ate: hoje, dias: 7 });
  const cartoes: Record<string, Cartao> = Object.fromEntries(
    painel.cartoes.map((c: Cartao) => [c.codigo, c]),
  );
  const resumo = Object.fromEntries(
    Object.values(cartoes).map((c) => [c.codigo, [c.valor, valores(c.cobertura)]]),
  );
  assert.deepEqual(resumo, {
    // 0007, 0012, 0100, -3 e 0200. Fora: a arquivada e os dois externos.
    ATIVOS: [5, { femeas: 3, machos: 1, semSexo: 1 }],
    // Só a 0007. A 0012 terminou hoje, a 0200 não tem sexo e a 0300 está arquivada.
    EM_LACTACAO: [1, { femeas: 3, lactacaoSemSexo: 1 }],
    LACTACAO_PENDENTE: [1, {}],
    // 20,10 + 0,20 + 10,05 + 0,00 + 5,00. O sétimo dia anterior fica fora.
    LEITE_INDIVIDUAL: ['35.35', { animais: 3, dias: 3 }],
    TANQUE: ['1900.30', { dias: 2 }],
    // (10 - 3) + 5.
    DOSES: [12, { extrato: 12, comDoses: 2, divergentes: 0 }],
  });
  for (const cartao of painel.cartoes) {
    assert.ok(cartao.definicao && cartao.unidade && (cartao.referencia || cartao.periodo));
    const { tipo, filtros } = cartao.registros;
    const lista = await ler(`/relatorios/${tipo}?${new URLSearchParams(filtros)}`);
    const formam: Record<string, unknown> = { ...valores(lista.totais), total: lista.total };
    const campo = tipo === 'leite' ? 'litros' : tipo === 'estoque' ? 'doses' : 'total';
    assert.equal(formam[campo], cartao.valor, cartao.codigo);
    const { linhas } = await csv(`/relatorios/${tipo}/csv?${new URLSearchParams(filtros)}`);
    assert.equal(linhas.length, lista.total, cartao.codigo);
  }
});

test('período sem medição mostra ausência, e zero informado continua zero', async () => {
  const vazio = await ler(`/painel?de=${dia(60)}&ate=${dia(50)}`);
  const cartao = (codigo: string) => vazio.cartoes.find((c: Cartao) => c.codigo === codigo);
  assert.equal(cartao('LEITE_INDIVIDUAL').valor, null);
  assert.equal(cartao('TANQUE').valor, null);
  const um = await ler(`/relatorios/leite?de=${dia(1)}&ate=${dia(1)}&busca=0012`);
  assert.equal(valores(um.totais).litros, '0.00');
  const resumo = await ler(`/relatorios/leite?visao=ANIMAIS&de=${dia(6)}&ate=${hoje}`);
  const linhas = Object.fromEntries(resumo.itens.map((i: { brinco: string }) => [i.brinco, i]));
  assert.deepEqual(Object.keys(linhas).sort(), ['0007', '0012', '0100', '0200', '0300']);
  assert.deepEqual(
    [linhas['0007'].litros, linhas['0007'].dias, linhas['0007'].media],
    ['30.35', 3, '10.12'],
  );
  assert.equal(linhas['0012'].litros, '0.00');
  assert.deepEqual([linhas['0100'].litros, linhas['0100'].dias], [null, 0]);
  assert.deepEqual(valores(resumo.totais), { litros: '35.35', animais: 3, semDado: 2 });
  const sem = await ler(`/relatorios/leite?visao=ANIMAIS&medicao=SEM_DADO&de=${dia(6)}&ate=${hoje}`);
  assert.equal(sem.total, 2);
  assert.equal(valores(sem.totais).litros, null);
  const { linhas: exportadas } = await csv(
    `/relatorios/leite/csv?visao=ANIMAIS&de=${dia(6)}&ate=${hoje}`,
  );
  assert.equal(exportadas.find((l) => l[0] === '0100')![3], '');
  assert.equal(exportadas.find((l) => l[0] === '0012')![3], '0,00');
});

test('o CSV traz todas as páginas do filtro, na ordem da tela', async () => {
  const extras = Array.from({ length: 60 }, (_, i) => ({
    brinco: 'P' + String(i).padStart(3, '0'),
    nome: 'Página',
    sexo: 'F' as const,
  }));
  await api.base.banco.db.insert(animais).values(extras);
  const filtro = 'busca=p%C3%A1gina&sexo=F';
  const vistos: string[] = [];
  for (let pagina = 1; pagina <= 3; pagina++) {
    const r = await ler(`/relatorios/rebanho?${filtro}&pagina=${pagina}`);
    assert.equal(r.total, 60);
    assert.equal(valores(r.totais).femeas, 60);
    vistos.push(...r.itens.map((i: { brinco: string }) => i.brinco));
  }
  // A página informada não restringe a exportação.
  const { linhas } = await csv(`/relatorios/rebanho/csv?${filtro}&pagina=2&limite=10`);
  assert.deepEqual(
    linhas.map((l) => l[0]),
    vistos,
  );
  const lista = await ler(`/animais?${filtro}`);
  assert.equal(lista.total, 60);
  await api.base.banco.db.delete(animais).where(sql`${animais.brinco} like 'P%'`);
});

test('o CSV preserva separadores, aspas, acentos e zeros e neutraliza fórmulas', async () => {
  const { texto, cabecalho, linhas, resposta } = await csv('/relatorios/rebanho/csv');
  assert.match(resposta.headers.get('content-type')!, /^text\/csv; charset=utf-8/);
  assert.equal(
    resposta.headers.get('content-disposition'),
    `attachment; filename="relatorio-rebanho-${hoje}.csv"`,
  );
  assert.deepEqual(cabecalho.slice(0, 5), ['Brinco', 'Nome', 'Sexo', 'Raça', 'Nascimento']);
  const nomes = Object.fromEntries(linhas.map((l) => [l[0], l]));
  assert.equal(nomes['0007'][1], 'Flor; "a bela", São João');
  assert.equal(nomes['0012'][1], "'=SOMA(A1:A9)");
  assert.equal(nomes['0012'][4], '2020-02-29');
  assert.deepEqual(nomes['0012'].slice(8), ['0007', 'Trovão']);
  assert.equal(nomes['0100'][1], "'+55 11");
  assert.equal(nomes["'-3"][1], "'@cmd");
  assert.equal(nomes['0200'][2], '');
  assert.ok(texto.includes('0007;"Flor; ""a bela"", São João";Fêmea'));
  assert.ok(texto.endsWith('\r\n'));
  // A tela recebe o valor original. A proteção existe só no arquivo.
  const tela = await ler('/relatorios/rebanho?busca=0012');
  assert.equal(tela.itens[0].nome, '=SOMA(A1:A9)');
  const estoque = await csv('/relatorios/estoque/csv');
  const lote = estoque.linhas.find((l) => l[4] === '0001')!;
  assert.deepEqual(lote.slice(2, 4), ['001', 'Central; fictícia']);
  assert.deepEqual(lote.slice(6), ['7', '7', 'Confere', 'Informado', '123,45']);
  assert.deepEqual(estoque.linhas.find((l) => l[4] === '0002')!.slice(9), ['Doação', '0,00']);
  assert.deepEqual(estoque.linhas.find((l) => l[4] === '0003')!.slice(9), ['Desconhecido', '']);
});

test('a exportação é do ADMIN e registra autor, filtros e quantidade', async () => {
  for (const quem of [api.operador, api.consulta])
    assert.equal((await ler('/relatorios/rebanho/csv', 403, quem)).codigo, 'SEM_PERMISSAO');
  assert.equal((await api.requisitar('/relatorios/rebanho/csv')).status, 401);
  assert.equal((await api.requisitar('/painel')).status, 401);
  const { db } = api.base.banco;
  const exportacoes = () =>
    db
      .select()
      .from(auditoria)
      .where(eq(auditoria.acao, 'EXPORTACAO'))
      .orderBy(desc(auditoria.instante));
  const antes = (await exportacoes()).length;
  await csv('/relatorios/rebanho/csv?situacao=arquivados&limite=5');
  await csv('/relatorios/leite/csv');
  const depois = await exportacoes();
  assert.equal(depois.length, antes + 2);
  const [leite, rebanho] = depois;
  assert.deepEqual(rebanho.detalhes, {
    tipo: 'rebanho',
    linhas: 1,
    filtros: { busca: '', origem: 'REBANHO', ordenar: 'brinco', situacao: 'arquivados' },
  });
  // O período padrão também fica registrado.
  assert.deepEqual((leite.detalhes as { filtros: object }).filtros, {
    busca: '',
    visao: 'LANCAMENTOS',
    de: dia(29),
    ate: hoje,
  });
  const [admin] = await db.select().from(usuarios).where(eq(usuarios.email, 'admin@example.test'));
  assert.equal(rebanho.autorId, admin.id);
});

test('reprodução reúne inseminações e partos e separa cancelados e sem data', async () => {
  const todos = await ler('/relatorios/reproducao');
  assert.deepEqual(
    todos.itens.map((i: Record<string, unknown>) => [i.data, i.evento, i.resultado]),
    [
      [dia(20), 'Parto', null],
      [dia(30), 'Inseminação', 'Vazia'],
      [null, 'Inseminação', null],
    ],
  );
  assert.deepEqual(valores(todos.totais), { inseminacoes: 2, partos: 1, crias: 0, semData: 1 });
  const periodo = await ler(`/relatorios/reproducao?de=${dia(30)}&ate=${dia(20)}`);
  assert.equal(periodo.total, 2);
  const cancelada = await ler('/relatorios/reproducao?situacao=canceladas');
  assert.deepEqual(
    [cancelada.total, cancelada.itens[0].touro, cancelada.itens[0].situacao],
    [1, 'Trovão', 'Cancelada'],
  );
  const partosApenas = await ler(`/relatorios/reproducao?evento=PARTO&matrizId=${ids['0007']}`);
  assert.equal(partosApenas.total, 1);
  assert.equal((await csv('/relatorios/reproducao/csv?situacao=todas')).linhas.length, 4);
});

test('saldo que difere do extrato aparece no painel e no relatório', async () => {
  const { db } = api.base.banco;
  await db.update(lotes).set({ saldo: 9 }).where(eq(lotes.id, ids.lote));
  try {
    const painel = await ler('/painel');
    const doses = painel.cartoes.find((c: Cartao) => c.codigo === 'DOSES');
    assert.equal(doses.valor, 14);
    assert.deepEqual(valores(doses.cobertura), { extrato: 12, comDoses: 2, divergentes: 1 });
    const lista = await ler('/relatorios/estoque?divergente=true');
    assert.equal(lista.total, 1);
    assert.deepEqual(
      [lista.itens[0].saldo, lista.itens[0].extrato, lista.itens[0].conferencia],
      [9, 7, 'Divergente'],
    );
  } finally {
    await db.update(lotes).set({ saldo: 7 }).where(eq(lotes.id, ids.lote));
  }
  assert.equal((await ler('/relatorios/estoque?disponivel=true')).total, 2);
});

test('cada relatório recusa filtros que não são seus', async () => {
  const casos: [string, number, string][] = [
    ['/relatorios/vendas', 404, 'RELATORIO_AUSENTE'],
    ['/relatorios/constructor', 404, 'RELATORIO_AUSENTE'],
    ['/relatorios/rebanho?de=' + hoje, 400, 'ENTRADA_INVALIDA'],
    ['/relatorios/estoque?sexo=F', 400, 'ENTRADA_INVALIDA'],
    ['/relatorios/rebanho?sexo=X', 400, 'ENTRADA_INVALIDA'],
    ['/relatorios/rebanho?limite=101', 400, 'ENTRADA_INVALIDA'],
    ['/relatorios/rebanho?busca=a&busca=b', 400, 'ENTRADA_INVALIDA'],
    ['/relatorios/leite?medicao=SEM_DADO', 400, 'FILTRO_INVALIDO'],
    ['/relatorios/leite?visao=TANQUE&busca=1', 400, 'FILTRO_INVALIDO'],
    [`/relatorios/leite?de=${hoje}&ate=${dia(1)}`, 400, 'INTERVALO_INVALIDO'],
    ['/relatorios/leite?de=2020-01-01&ate=2022-01-01', 400, 'INTERVALO_GRANDE'],
    [`/relatorios/reproducao?de=${hoje}&ate=${dia(1)}`, 400, 'INTERVALO_INVALIDO'],
    ['/painel?de=2026-02-30', 400, 'ENTRADA_INVALIDA'],
  ];
  for (const [rota, status, codigo] of casos)
    assert.equal((await ler(rota, status)).codigo, codigo, rota);
});
