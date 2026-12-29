import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer, type AddressInfo } from 'node:net';
import { desc, eq } from 'drizzle-orm';
import { chromium, type Browser } from 'playwright';
import type { criarApp } from '../../src/app';
import type { prepararBase } from '../helpers/base';

let app: Awaited<ReturnType<typeof criarApp>>,
  base: Awaited<ReturnType<typeof prepararBase>>,
  browser: Browser;
let endereco: string;
const senha = randomBytes(24).toString('hex'),
  email = 'admin@example.test';
const evidencias = process.env.EVIDENCIAS_DIR || '.local/evidencias';
before(async () => {
  const portaLivre = createServer();
  await new Promise<void>((r) => portaLivre.listen(0, '127.0.0.1', r));
  const porta = (portaLivre.address() as AddressInfo).port;
  await new Promise<void>((r, j) => portaLivre.close((e) => (e ? j(e) : r())));
  endereco = 'http://127.0.0.1:' + porta;
  process.env.APP_ORIGIN = endereco;
  const { prepararBase } = await import('../helpers/base.js');
  const { criarApp } = await import('../../src/app.js');
  const { UsuariosService } = await import('../../src/modulos/identidade/usuarios.service.js');
  base = await prepararBase();
  await new UsuariosService(base.banco).criar({
    nome: 'Administração de teste',
    email,
    senha,
    perfil: 'ADMIN',
  });
  const { usuarios } = await import('../../src/plataforma/schema.js');
  const { senhaHash } = await import('../../src/modulos/identidade/tokens.js');
  await base.banco.db.insert(usuarios).values({
    nome: 'Operador móvel',
    email: 'campo@example.test',
    perfil: 'OPERADOR',
    senhaHash: await senhaHash(senha),
  });
  app = await criarApp();
  const { publicarInterface } = await import('../../src/plataforma/interface.js');
  publicarInterface(app);
  await app.listen(porta, '127.0.0.1');
  browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
  );
  await mkdir(evidencias, { recursive: true });
});
after(async () => {
  await browser?.close();
  await app?.close();
  await base?.fechar();
});
test('computador | ajuda, falha de login, administração, fichas e saída', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  try {
    await page.goto(endereco);
    await page.getByRole('heading', { name: 'Acesse sua conta' }).waitFor();
    await page.locator('.pastagem img').evaluate((img) => (img as HTMLImageElement).decode());
    await page.screenshot({ path: resolve(evidencias, 'entrada-computador.png') });
    await page.getByRole('button', { name: 'Ajuda de acesso' }).click();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByText('Informe um e-mail válido.').waitFor();
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill('erro-de-teste');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'E-mail ou senha inválidos.' }).waitFor();
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Mostrar senha' }).click();
    await page.locator('#senha[type=text]').waitFor();
    await page.getByRole('button', { name: 'Ocultar senha' }).click();
    await page.getByLabel('Lembrar meu e-mail').check();
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('link', { name: 'Usuários' }).click();
    // A URL muda depois que o módulo da rota carrega. Recarregar antes volta ao rebanho.
    await page.waitForURL('**/usuarios');
    await page.reload();
    await page.getByRole('button', { name: 'Criar acesso' }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Operador de teste');
    await page.getByLabel('E-mail', { exact: true }).fill('operador@example.test');
    await page.getByLabel('Senha inicial').fill(senha);
    await page.getByRole('button', { name: 'Salvar acesso' }).click();
    await page.getByText('Conta criada.').waitFor();
    await page.getByRole('link', { name: 'Rebanho', exact: true }).click();
    await page.getByRole('button', { name: 'Cadastrar animal' }).click();
    await page.getByLabel('Brinco', { exact: true }).fill('0047');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await page.getByRole('heading', { name: 'Brinco 0047' }).waitFor();
    await page.getByRole('button', { name: 'Corrigir ficha' }).click();
    await page.getByLabel('Nome (opcional)').fill('Mimosa');
    await page.getByLabel('Motivo da correção').fill('Conferência da ficha fictícia');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await page.getByText('Conferência da ficha fictícia', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    // Duas abas abertas na mesma versão. A segunda mantém o rascunho e recarrega.
    const outra = await ctx.newPage();
    outra.setDefaultTimeout(8000);
    await outra.goto(endereco + '/rebanho');
    for (const aba of [page, outra]) {
      await aba.getByLabel('Brinco ou nome do animal').fill('0047');
      await aba.getByRole('button', { name: 'Buscar', exact: true }).click();
      await aba.getByRole('button', { name: 'Abrir ficha 0047' }).click();
      await aba.getByRole('button', { name: 'Corrigir ficha' }).click();
      await aba.getByLabel('Motivo da correção').fill('Edição em duas abas');
    }
    await page.getByRole('combobox', { name: 'Sexo', exact: true }).selectOption('F');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await page.getByText('Ficha atualizada.').waitFor();
    await outra.getByLabel('Nome (opcional)').fill('Mimosa II');
    await outra.getByRole('button', { name: 'Salvar ficha' }).click();
    await outra.getByRole('button', { name: 'Recarregar ficha' }).waitFor();
    await outra.screenshot({ path: resolve(evidencias, 'conflito-computador.png') });
    await outra.getByRole('button', { name: 'Recarregar ficha' }).click();
    await outra.getByText('Ficha recarregada.').waitFor();
    assert.equal(await outra.getByLabel('Nome (opcional)').inputValue(), 'Mimosa II');
    assert.equal(await outra.getByRole('combobox', { name: 'Sexo', exact: true }).inputValue(), 'F');
    assert.equal(await outra.getByLabel('Motivo da correção').inputValue(), 'Edição em duas abas');
    await outra.getByRole('button', { name: 'Salvar ficha' }).click();
    await outra.getByText('Ficha atualizada.').waitFor();
    const { rows } = await base.banco.pool.query("select nome, sexo from animais where brinco='0047'");
    assert.deepEqual(rows, [{ nome: 'Mimosa II', sexo: 'F' }]);
    // Arquivar e reativar mantêm a busca ao voltar à lista.
    await outra.getByRole('button', { name: 'Arquivar', exact: true }).click();
    await outra.getByLabel('Motivo', { exact: true }).fill('Saída fictícia');
    await outra.getByRole('button', { name: 'Arquivar', exact: true }).click();
    await outra.getByText('Ficha arquivada.').waitFor();
    await outra.getByRole('button', { name: 'Fechar ficha' }).click();
    await outra.getByRole('heading', { name: 'Nenhum animal encontrado' }).waitFor();
    assert.equal(await outra.getByLabel('Brinco ou nome do animal').inputValue(), '0047');
    await outra.getByLabel('Situação dos animais').selectOption('arquivados');
    await outra.getByRole('button', { name: 'Abrir ficha 0047' }).click();
    await outra.getByRole('button', { name: 'Reativar', exact: true }).click();
    await outra.getByLabel('Motivo', { exact: true }).fill('Retorno fictício');
    await outra.getByLabel('Brinco conferido').fill('0048');
    await outra.getByRole('button', { name: 'Reativar', exact: true }).click();
    await outra.getByText('O brinco conferido é diferente do registrado.').waitFor();
    await outra.getByLabel('Brinco conferido').fill('0047');
    await outra.getByRole('button', { name: 'Reativar', exact: true }).click();
    await outra.getByText('Ficha reativada.').waitFor();
    await outra.close();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await page.getByText('Você saiu do sistema.').waitFor();
    assert.equal(await page.locator('#email').inputValue(), email);
    assert.equal((await ctx.request.get(endereco + '/api/v1/auth/eu')).status(), 401);
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('importação | conflito, correção, recibo repetido e filha só com a mãe', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'pt-BR' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  try {
    await base.banco.pool.query('delete from animais');
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('link', { name: 'Importar' }).click();
    const [modelo] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Baixar modelo' }).click(),
    ]);
    assert.equal(modelo.suggestedFilename(), 'modelo-animais.csv');
    await page.getByLabel('Arquivo CSV').setInputFiles('README.md');
    await page.getByRole('button', { name: 'Ver prévia' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Arquivo CSV').setInputFiles('docs/exemplos/animais-com-conflito.csv');
    await page.getByRole('button', { name: 'Ver prévia' }).click();
    await page.getByText('Brinco repetido no arquivo. Confira também a linha 4.').waitFor();
    await page.getByText('Brinco repetido no arquivo. Confira também a linha 2.').waitFor();
    assert.equal(await page.getByRole('button', { name: /^Confirmar/ }).count(), 0);
    await page.screenshot({ path: resolve(evidencias, 'previa-com-erro.png') });
    await page.getByRole('link', { name: 'Enviar outro arquivo' }).click();
    await page.getByLabel('Arquivo CSV').setInputFiles('docs/exemplos/animais-corrigido.csv');
    await page.getByRole('button', { name: 'Ver prévia' }).click();
    // Outra aba com a mesma prévia repete a confirmação.
    await page.getByRole('button', { name: 'Confirmar 5 fichas' }).waitFor();
    const outra = await ctx.newPage();
    await outra.goto(page.url());
    await outra.getByRole('button', { name: 'Confirmar 5 fichas' }).waitFor();
    for (const aba of [page, outra]) {
      await aba.getByRole('button', { name: 'Confirmar 5 fichas' }).click();
      await aba.getByText('5 fichas criadas').waitFor();
    }
    await outra.close();
    const { rows } = await base.banco.pool.query('select count(*)::int n from animais');
    assert.equal(rows[0].n, 5);
    await page.screenshot({ path: resolve(evidencias, 'recibo.png') });
    await page.getByRole('link', { name: '0058' }).click();
    await page.getByRole('heading', { name: 'Brinco 0058' }).waitFor();
    const mae = page.getByRole('region', { name: 'Mãe' });
    await mae.getByText('Desconhecida').waitFor();
    await page.getByRole('button', { name: 'Informar filiação' }).click();
    await page.getByLabel('Brinco ou nome: mãe').fill('0047');
    await page.getByRole('button', { name: 'Buscar mãe' }).click();
    await page.getByRole('button', { name: '0047 · Mimosa' }).click();
    await page.getByLabel('Fonte da informação').fill('Caderno de partos fictício');
    await page.getByRole('button', { name: 'Salvar filiação' }).click();
    await page.getByText('Filiação atualizada.').waitFor();
    await page.getByText('Mãe 0047 · Mimosa · Pai desconhecido').waitFor();
    await page.getByRole('region', { name: 'Pai' }).getByText('Desconhecido', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(evidencias, 'filiacao.png') });
    // Tentativa de ciclo a partir da ficha da mãe, aberta pelo link.
    await mae.getByRole('link', { name: '0047 · Mimosa' }).click();
    await page.getByRole('heading', { name: 'Brinco 0047' }).waitFor();
    await page.getByRole('button', { name: 'Informar filiação' }).click();
    await page.getByLabel('Brinco ou nome: mãe').fill('0058');
    await page.getByRole('button', { name: 'Buscar mãe' }).click();
    await page.getByRole('button', { name: '0058 · Lua' }).click();
    await page.getByLabel('Fonte da informação').fill('Teste de ciclo');
    await page.getByRole('button', { name: 'Salvar filiação' }).click();
    await page.getByText('Este vínculo formaria um ciclo.').waitFor();
    await page.goBack();
    await page.getByRole('heading', { name: 'Brinco 0058' }).waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.waitForURL(endereco + '/rebanho');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Abrir ficha 0058' }).click();
    await mae.getByRole('link').first().waitFor();
    await page.screenshot({ path: resolve(evidencias, 'filiacao-celular.png') });
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('produção e saúde | lacuna, correção, tanque separado e pendência', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  try {
    await base.banco.pool.query(
      "insert into animais(brinco,nome,sexo) values('0101','Jabuticaba','F'),('0102','Serena','F')",
    );
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir ficha 0101' }).click();
    await page.getByRole('button', { name: 'Produção', exact: true }).click();
    await page.getByRole('button', { name: 'Informar período' }).click();
    await page.getByLabel('Início', { exact: true }).fill('2026-01-05');
    await page.getByRole('button', { name: 'Salvar período' }).click();
    await page.getByText('Início 05/01/2026 · Em aberto').waitFor();
    await page.getByLabel('Até', { exact: true }).fill('2026-01-12');
    await page.getByLabel('Até', { exact: true }).blur();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('De', { exact: true }).fill('2026-01-10');
    await page.getByLabel('De', { exact: true }).blur();
    await page.getByText('0,00 L').waitFor();
    const lancamento = page.waitForRequest(
      (req) => req.url().endsWith('/producoes') && req.method() === 'POST',
    );
    for (const [data, litros] of [
      ['2026-01-10', '25,50'],
      ['2026-01-12', '27'],
    ]) {
      await page.getByLabel('Data', { exact: true }).fill(data);
      await page.getByLabel('Litros', { exact: true }).fill(litros);
      await page.getByLabel('Origem da medição').fill('Medidor fictício');
      await page.getByRole('button', { name: 'Conferir lançamento' }).click();
      const conferencia = page.getByRole('group', { name: 'Conferência do lançamento' });
      await conferencia.getByText('Brinco 0101 · Jabuticaba').waitFor();
      await page.getByRole('button', { name: 'Confirmar lançamento' }).click();
      await page.getByText('Lançamento gravado').waitFor();
    }
    assert.equal((await lancamento).postDataJSON().litros, '25.50');
    await page.getByText('52,50 L registrados em 2 dias de 3.').waitFor();
    await page.getByRole('dialog').locator('.dias').getByText('25,50 L', { exact: true }).waitFor();
    await page.getByText('Média de 26,25 L por dia medido.').waitFor();
    assert.equal(await page.getByText('Sem lançamento').count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText('52,50 L registrados').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(evidencias, 'producao-celular.png') });
    // Correção com outra gravação no meio do caminho.
    await page.getByRole('button', { name: 'Corrigir 12/01/2026' }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('inputmode') === 'decimal');
    await base.banco.pool.query("update producoes set versao=2, litros=28 where data='2026-01-12'");
    await page.getByLabel('Litros', { exact: true }).fill('27,30');
    await page.getByLabel('Motivo da correção').fill('Leitura conferida');
    await page.getByRole('button', { name: 'Salvar correção' }).click();
    await page.getByRole('button', { name: 'Recarregar lançamento' }).click();
    await page.getByText('Registro atual: 28,00 L').waitFor();
    assert.equal(await page.getByLabel('Litros', { exact: true }).inputValue(), '27,30');
    await page.getByRole('button', { name: 'Salvar correção' }).click();
    await page.getByText('52,80 L registrados em 2 dias de 3.').waitFor();
    await page.getByText('Antes: 28,00 L em 12/01/2026. Leitura conferida').waitFor();
    await page.getByRole('button', { name: 'Saúde', exact: true }).click();
    await page.getByRole('button', { name: 'Nova ocorrência' }).click();
    await page.getByLabel('Descrição').fill('Mancando da pata esquerda');
    await page.getByLabel('Quem observou').fill('Tratador fictício');
    await page.getByRole('button', { name: 'Salvar ocorrência' }).click();
    await page.getByText('Mancando da pata esquerda').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'saude-celular.png') });
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    // Só se sabe que está em lactação: contagem separada e filtro de revisão.
    await page.getByRole('button', { name: 'Abrir ficha 0102' }).click();
    await page.getByRole('button', { name: 'Produção', exact: true }).click();
    await page.getByRole('button', { name: 'Início desconhecido' }).click();
    await page.getByLabel('Fonte da informação').fill('Contagem do rebanho');
    await page.getByRole('button', { name: 'Salvar período' }).click();
    await page.getByText('A confirmar.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByText('Em lactação hoje: 1 fêmea com período documentado · 1 a confirmar').waitFor();
    await page.getByLabel('Lactação dos animais').selectOption('PENDENTE');
    await page.getByText('1 animal', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Abrir ficha 0102' }).waitFor();
    await page.screenshot({ path: resolve(evidencias, 'pendentes-celular.png') });
    await page.getByRole('link', { name: 'Tanque' }).click();
    await page.getByLabel('Litros', { exact: true }).fill('4321,09');
    await page.getByLabel('Origem da medição').fill('Régua fictícia');
    await page.getByRole('button', { name: 'Conferir lançamento' }).click();
    await page.getByText('Tanque coletivo').waitFor();
    await page.getByRole('button', { name: 'Confirmar lançamento' }).click();
    await page.getByText('4.321,09 L registrados em 1 dia de 30.').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'tanque-celular.png') });
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('estoque | touro externo, dez doses, envio repetido, estorno e conferência', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const consultar = async (texto: string) => (await base.banco.pool.query(texto)).rows;
  const semRolagem = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const mover = async (tipo: string, quantidade: string, motivo: string) => {
    await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption(tipo);
    await page.getByLabel('Quantidade de doses').fill(quantidade);
    await page.getByLabel('Motivo', { exact: true }).fill(motivo);
    await page.getByRole('button', { name: 'Gravar movimento' }).click();
  };
  try {
    await base.banco.pool.query("insert into animais(brinco,nome,sexo) values('0201','Pitanga','F')");
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir ficha 0201' }).waitFor();
    const contagem = await page.getByText(/^\d+ anima(l|is)$/).innerText();
    await semRolagem();
    await page.getByRole('link', { name: 'Estoque' }).click();
    await page.getByRole('heading', { name: 'Nenhum lote cadastrado' }).waitFor();
    await page.getByRole('link', { name: 'Fornecedores' }).click();
    await page.getByRole('button', { name: 'Cadastrar fornecedor' }).click();
    await page.getByLabel('Nome do fornecedor').fill('Central fictícia');
    await page.getByRole('button', { name: 'Salvar fornecedor' }).click();
    await page.getByText('Central fictícia foi cadastrado.').waitFor();
    await page.getByRole('link', { name: 'Touros' }).click();
    await page.getByRole('button', { name: 'Cadastrar touro' }).click();
    await page.getByLabel('Nome do touro').fill('Trovão');
    await page.getByLabel('Central', { exact: true }).fill('Central A');
    await page.getByLabel('Código na central').fill('hol-001');
    await page.getByRole('button', { name: 'Salvar touro' }).click();
    await page.getByText('Trovão foi cadastrado.').waitFor();
    await semRolagem();
    await page.getByRole('link', { name: 'Ver lotes de Trovão' }).click();
    await page.getByRole('heading', { name: 'Nenhum lote encontrado' }).waitFor();
    await page.getByRole('button', { name: 'Criar lote' }).click();
    const touro = page.getByRole('combobox', { name: 'Touro', exact: true });
    await touro.locator('option', { hasText: 'Trovão · HOL-001' }).waitFor({ state: 'attached' });
    assert.notEqual(await touro.inputValue(), '');
    await page
      .getByRole('combobox', { name: 'Fornecedor', exact: true })
      .selectOption({ label: 'Central fictícia' });
    await page.getByLabel('Código do lote').fill('demo-1');
    await page.getByLabel('Localização').fill('Botijão 1, caneca 2');
    await page.getByRole('combobox', { name: 'Custo por dose' }).selectOption('INFORMADO');
    await page.getByLabel('Valor em reais').fill('45,90');
    await page.screenshot({ path: resolve(evidencias, 'lote-novo-celular.png'), fullPage: true });
    await page.getByRole('button', { name: 'Salvar lote' }).click();
    await page.getByRole('heading', { name: 'DEMO-1' }).waitFor();
    await page.getByText('R$ 45,90 por dose').waitFor();
    await page.getByText('Nenhum movimento.').waitFor();
    // O servidor grava, mas a resposta se perde. Repetir o envio devolve o mesmo recibo.
    let perdidas = 0;
    await page.route(
      (url) => url.pathname.endsWith('/movimentos'),
      async (rota) => {
        if (rota.request().method() !== 'POST' || perdidas) return rota.continue();
        perdidas++;
        await rota.fetch();
        await rota.abort();
      },
    );
    await mover('ENTRADA', '10', 'Compra');
    await page.getByRole('alert').filter({ hasText: 'A confirmação não chegou.' }).waitFor();
    assert.deepEqual(await consultar('select count(*)::int n from movimentos'), [{ n: 1 }]);
    await page.getByRole('button', { name: 'Gravar movimento' }).click();
    await page.getByText('Entrada de 10 doses. Saldo após a operação: 10.').waitFor();
    assert.deepEqual(await consultar('select count(*)::int n from movimentos'), [{ n: 1 }]);
    await mover('SAIDA', '11', 'Saída acima do saldo');
    await page.getByRole('alert').filter({ hasText: 'O lote tem 10 doses.' }).waitFor();
    await mover('SAIDA', '2', 'Perda no manejo');
    await page.getByText('Saída de 2 doses. Saldo após a operação: 8.').waitFor();
    await page.getByRole('button', { name: 'Estornar saída de 2 doses' }).click();
    await page.getByLabel('Motivo do estorno').fill('Lançada no lote errado');
    await page.getByRole('button', { name: 'Confirmar estorno' }).click();
    await page.getByText('Movimento estornado. Saldo após a operação: 10.').waitFor();
    const extrato = page.getByRole('list', { name: 'Extrato do lote' });
    await extrato.getByText('Estorno de saída').waitFor();
    assert.equal(await extrato.getByRole('listitem').count(), 3);
    assert.equal(await page.getByRole('button', { name: /^Estornar saída/ }).count(), 0);
    await page.getByRole('group', { name: 'Saldo do lote' }).getByText('10 doses em saldo').waitFor();
    await semRolagem();
    await page.screenshot({ path: resolve(evidencias, 'lote-celular.png'), fullPage: true });
    // Correção com outra gravação no meio do caminho.
    await page.getByRole('button', { name: 'Corrigir dados' }).click();
    await page.getByLabel('Localização').fill('Botijão 2');
    assert.ok(await page.getByRole('combobox', { name: 'Touro', exact: true }).isDisabled());
    await consultar("update lotes set versao=2, custo_situacao='DOACAO', custo_centavos=0");
    await page.getByLabel('Motivo da correção').fill('Troca de botijão');
    await page.getByRole('button', { name: 'Salvar correção' }).click();
    await page.getByRole('button', { name: 'Recarregar lote' }).click();
    await page.getByText('O que você digitou foi mantido.').waitFor();
    assert.equal(await page.getByLabel('Localização').inputValue(), 'Botijão 2');
    assert.equal(await page.getByRole('combobox', { name: 'Custo por dose' }).inputValue(), 'DOACAO');
    await page.getByRole('button', { name: 'Salvar correção' }).click();
    await page.getByText('Dados do lote corrigidos.').waitFor();
    await page.getByText('Doação, sem custo', { exact: true }).waitFor();
    // Saldo fora do extrato bloqueia a baixa até a contagem.
    await consultar('update lotes set saldo=12');
    await mover('SAIDA', '1', 'Baixa durante a divergência');
    await page.getByRole('alert').filter({ hasText: 'O saldo diverge do extrato.' }).waitFor();
    await page.getByRole('heading', { name: 'Saldo divergente' }).waitFor();
    await page.getByLabel('Doses contadas').fill('9');
    await page.getByLabel('Motivo da correção').fill('Contagem no botijão');
    await page.screenshot({ path: resolve(evidencias, 'divergencia-celular.png') });
    await page.getByRole('button', { name: 'Registrar conferência' }).click();
    await page.getByText('Conferência registrada. Saldo atual: 9.').waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Saldo divergente' }).count(), 0);
    await extrato.getByText('Ajuste de saída').waitFor();
    // A ficha do touro externo não oferece produção nem arquivamento.
    await page.getByRole('link', { name: 'Trovão' }).click();
    await page.getByRole('heading', { name: 'Trovão' }).waitFor();
    await page.getByText('Externo, fora da contagem do rebanho', { exact: true }).waitFor();
    for (const name of ['Produção', 'Arquivar'])
      assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByText(contagem, { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Abrir ficha 0201' }).click();
    await page.getByRole('button', { name: 'Informar filiação' }).click();
    await page.getByLabel('Brinco ou nome: pai').fill('trov');
    await page.getByRole('button', { name: 'Buscar pai' }).click();
    await page.getByRole('button', { name: 'Trovão (externo)' }).waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('link', { name: 'Estoque' }).click();
    await page.getByText('9 doses em 1 lote').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'estoque-computador.png') });
    await page.getByRole('link', { name: 'DEMO-1' }).click();
    await page.getByRole('heading', { name: 'DEMO-1' }).waitFor();
    await extrato.getByText('Estorno de saída').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'lote-computador.png') });
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('reprodução | dose única enviada duas vezes, histórico, parto e cancelamento', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const consultar = async (texto: string) => (await base.banco.pool.query(texto)).rows;
  const ficha = page.getByRole('dialog');
  const evento = (texto: string) => ficha.getByRole('article').filter({ hasText: texto });
  const semRolagem = async () =>
    assert.ok(await ficha.evaluate((d) => d.scrollWidth <= d.clientWidth), 'a ficha não rola de lado');
  try {
    await consultar(`
      with matrizes as (insert into animais(brinco,nome,sexo)
          values('0301','Violeta','F'),('0302','Safira','F'),('0303','Topázio','M')),
        pai as (insert into animais(origem,nome,sexo) values('EXTERNO','Relâmpago','M') returning id),
        t as (insert into touros(animal_id,central,codigo) select id,'Central B','HOL-9' from pai returning id),
        f as (insert into fornecedores(nome) values('Fornecedor da reprodução') returning id),
        l as (insert into lotes(touro_id,fornecedor_id,codigo,localizacao,custo_situacao,saldo)
          select t.id,f.id,'UNICA','Botijão 3','DESCONHECIDO',1 from t,f returning id)
      insert into movimentos(lote_id,tipo,variacao,saldo_apos,motivo,autor_id)
        select l.id,'ENTRADA',1,1,'Compra',(select id from usuarios limit 1) from l`);
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir ficha 0301' }).click();
    await page.getByRole('button', { name: 'Reprodução', exact: true }).click();
    await page.getByRole('button', { name: 'Registrar inseminação' }).click();
    await page.getByLabel('Data da inseminação').fill('2026-01-10');
    const lote = page.getByRole('combobox', { name: 'Lote da dose' });
    const opcao = lote.locator('option', { hasText: 'Relâmpago · UNICA · 1 dose' });
    await lote.selectOption((await opcao.getAttribute('value'))!);
    await page.getByText('Saldo após a baixa: 0').waitFor();
    await semRolagem();
    await page.screenshot({ path: resolve(evidencias, 'inseminacao-celular.png') });
    // O servidor grava, a resposta se perde e a pessoa envia de novo.
    const chaves: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/inseminacoes'))
        chaves.push(req.headers()['idempotency-key']);
    });
    let perdidas = 0;
    await page.route(
      (url) => url.pathname.endsWith('/inseminacoes'),
      async (rota) => {
        if (rota.request().method() !== 'POST' || perdidas) return rota.continue();
        perdidas++;
        await rota.fetch();
        await rota.abort();
      },
    );
    await page.getByRole('button', { name: 'Gravar inseminação' }).click();
    await page.getByRole('alert').filter({ hasText: 'A confirmação não chegou.' }).waitFor();
    await page.getByRole('button', { name: 'Gravar inseminação' }).click();
    await page.getByText('Saldo do lote após a baixa: 0.').waitFor();
    assert.ok(chaves[0]);
    assert.deepEqual(chaves, [chaves[0], chaves[0]]);
    const contar = `select (select count(*)::int from inseminacoes) eventos,
      (select count(*)::int from movimentos where inseminacao_id is not null) baixas`;
    assert.deepEqual(await consultar(contar), [{ eventos: 1, baixas: 1 }]);
    await page.getByRole('button', { name: 'Registrar inseminação' }).click();
    await page.getByRole('button', { name: 'Histórico', exact: true }).click();
    await page.getByLabel('Data, se conhecida').fill('2025-12-10');
    await page.getByLabel('Fonte do registro').fill('Caderno anterior');
    await page.getByRole('button', { name: 'Gravar inseminação' }).click();
    await page.getByText('O estoque não mudou.').waitFor();
    await evento('10/12/2025 · Histórico').getByText('Touro não informado').waitFor();
    const ordem = await ficha.getByRole('article').allTextContents();
    assert.ok(ordem[0].includes('10/01/2026') && ordem[1].includes('10/12/2025'));
    assert.deepEqual(await consultar(contar), [{ eventos: 2, baixas: 1 }]);
    const atual = evento('10/01/2026 · Atual');
    await atual.getByRole('button', { name: 'Informar resultado' }).click();
    await page.getByLabel('Data do resultado').fill('2026-02-20');
    await page.getByRole('combobox', { name: 'Resultado' }).selectOption('PRENHE');
    await page.getByLabel('Quem informou').fill('Veterinário fictício');
    await page.getByRole('button', { name: 'Gravar resultado' }).click();
    await atual.getByText('Informado por Veterinário fictício').waitFor();
    await atual.getByRole('button', { name: 'Informar resultado' }).click();
    const retificar = atual.getByLabel('Retificar registro');
    await retificar.selectOption({ index: 1 });
    await atual.getByLabel('Data do resultado').fill('2026-02-20');
    await atual.getByRole('combobox', { name: 'Resultado', exact: true }).selectOption('INCONCLUSIVO');
    await atual.getByLabel('Quem informou').fill('Revisão de ensaio');
    await atual.getByRole('button', { name: 'Gravar resultado' }).click();
    await atual.getByText(/Retifica .*20\/02\/2026/).waitFor();
    await semRolagem();
    await page.screenshot({ path: resolve(evidencias, 'reproducao-celular.png') });
    // O extrato mostra uma única saída e volta para a ficha.
    await atual.getByRole('link', { name: 'UNICA' }).click();
    await page.getByRole('heading', { name: 'UNICA' }).waitFor();
    const extrato = page.getByRole('list', { name: 'Extrato do lote' });
    await extrato.getByText('Inseminação de 0301 · Violeta em 10/01/2026').waitFor();
    assert.equal(await extrato.getByText('Saída', { exact: true }).count(), 1);
    await extrato.getByRole('link', { name: 'Ver inseminação na ficha' }).click();
    await page.getByRole('heading', { name: 'Brinco 0301' }).waitFor();
    await atual.waitFor();
    // Parto com duas crias e pai confirmado.
    await page.getByRole('button', { name: 'Registrar parto' }).click();
    await page.getByLabel('Data do parto').fill('2026-10-15');
    const ligada = page.getByRole('combobox', { name: 'Inseminação ligada ao parto' });
    await ligada.selectOption({ label: '10/01/2026 · Relâmpago' });
    for (const brinco of ['0302', '0303']) {
      await page.getByLabel('Brinco ou nome da cria').fill(brinco);
      await page.getByRole('button', { name: 'Buscar cria' }).click();
      await ficha.getByRole('button', { name: new RegExp('^' + brinco) }).click();
    }
    await page.getByLabel('A equipe confirmou Relâmpago como pai').check();
    await semRolagem();
    await page.screenshot({ path: resolve(evidencias, 'parto-celular.png') });
    await page.getByRole('button', { name: 'Gravar parto' }).click();
    await page.getByText('Parto gravado.').waitFor();
    const parto = evento('Pai confirmado: Relâmpago');
    await parto.getByRole('link', { name: '0302 · Safira' }).waitFor();
    await page.getByRole('button', { name: 'Ficha', exact: true }).click();
    await evento('Crias: 0302 · Safira, 0303 · Topázio').waitFor();
    await evento('Resultado informado: prenhe').waitFor();
    await evento('Retificação de resultado').waitFor();
    await ficha.getByText('Inseminação histórica').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(evidencias, 'historico-celular.png') });
    await page.getByRole('button', { name: 'Reprodução', exact: true }).click();
    await parto.getByRole('link', { name: '0303 · Topázio' }).click();
    await page.getByRole('heading', { name: 'Brinco 0303' }).waitFor();
    await ficha.getByRole('region', { name: 'Pai' }).getByText('Relâmpago').waitFor();
    await ficha.getByText('15/10/2026', { exact: true }).first().waitFor();
    await page.goBack();
    await page.getByRole('heading', { name: 'Brinco 0301' }).waitFor();
    await page.getByRole('button', { name: 'Reprodução', exact: true }).click();
    // O cancelamento pede a decisão sobre a dose e respeita o parto ligado.
    await atual.getByRole('button', { name: 'Cancelar inseminação' }).click();
    await page.getByLabel('Motivo do cancelamento').fill('Brinco trocado');
    await page.getByRole('button', { name: 'Confirmar cancelamento' }).click();
    await page.getByRole('alert').filter({ hasText: 'Informe se a dose foi usada.' }).waitFor();
    await page.getByLabel('Não. A dose volta ao lote').check();
    await page.getByRole('button', { name: 'Confirmar cancelamento' }).click();
    await page.getByRole('alert').filter({ hasText: 'Cancele o parto antes.' }).waitFor();
    await page.screenshot({ path: resolve(evidencias, 'cancelamento-celular.png') });
    await parto.getByRole('button', { name: 'Cancelar parto' }).click();
    await parto.getByLabel('Motivo do cancelamento').fill('Mãe trocada');
    assert.equal(await parto.getByLabel('Motivo do cancelamento').inputValue(), 'Mãe trocada');
    await parto.getByRole('button', { name: 'Confirmar cancelamento' }).click();
    await page
      .getByText('Parto cancelado.')
      .waitFor()
      .catch(async (erro) => {
        // Falhou uma vez sem causa conhecida. Guarda o estado da tela se voltar a ocorrer.
        console.log(await page.locator('dialog[open]').innerText());
        await page.screenshot({ path: resolve(evidencias, 'falha-parto-celular.png'), fullPage: true });
        throw erro;
      });
    await atual.getByRole('button', { name: 'Cancelar inseminação' }).click();
    await page.getByLabel('Não. A dose volta ao lote').check();
    await page.getByLabel('Motivo do cancelamento').fill('Brinco trocado');
    await page.getByRole('button', { name: 'Confirmar cancelamento' }).click();
    await page.getByText('Inseminação cancelada. A dose voltou ao lote.').waitFor();
    await atual.getByText('Dose devolvida ao lote.').waitFor();
    assert.deepEqual(await consultar("select saldo from lotes where codigo='UNICA'"), [{ saldo: 1 }]);
    assert.deepEqual(
      await consultar("select mae_id, pai_id, nascimento from animais where brinco in ('0302','0303')"),
      [1, 2].map(() => ({ mae_id: null, pai_id: null, nascimento: null })),
    );
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('relatórios | painel até a lista e o CSV, anexo com nova tentativa e perfil CONSULTA', async () => {
  const { usuarios, animais, producoes, auditoria } = await import('../../src/plataforma/schema.js');
  const { senhaHash } = await import('../../src/modulos/identidade/tokens.js');
  const { dataNaFazenda, somarDias } = await import('../../src/plataforma/tempo.js');
  const { db, pool } = base.banco;
  const [{ id: autorId }] = await db
    .insert(usuarios)
    .values({
      nome: 'Consulta de teste',
      email: 'consulta@example.test',
      perfil: 'CONSULTA',
      senhaHash: await senhaHash(senha),
    })
    .returning();
  const [ficha] = await db
    .insert(animais)
    .values([
      { brinco: '0071', nome: 'Relatório; "um"', sexo: 'F' as const },
      ...Array.from({ length: 30 }, (_, i) => ({ brinco: 'R' + (100 + i), sexo: 'F' as const })),
    ])
    .returning();
  await db.insert(producoes).values({
    animalId: ficha.id,
    data: somarDias(dataNaFazenda(), -2),
    litros: '21.50',
    origem: 'Caderno',
    autorId,
  });
  const contar = async (consulta: string) => (await pool.query(consulta)).rows[0].n as number;
  const ativos = await contar(
    "select count(*)::int n from animais where origem='REBANHO' and not arquivado",
  );
  const erros: string[] = [];
  const abrir = async (conta: string, opcoes: Parameters<Browser['newContext']>[0]) => {
    const ctx = await browser.newContext({ locale: 'pt-BR', ...opcoes });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => erros.push(e.message));
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(conta);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL('**/rebanho');
    return { ctx, page };
  };
  const { ctx, page } = await abrir(email, { viewport: { width: 1280, height: 900 } });
  try {
    await page.getByRole('link', { name: 'Painel' }).click();
    const cartao = page.getByRole('article', { name: 'Animais ativos' });
    await cartao.locator('.medida strong').waitFor();
    assert.equal(await cartao.locator('.medida strong').innerText(), String(ativos));
    await page.screenshot({ path: resolve(evidencias, 'painel-computador.png'), fullPage: true });
    // S7-16. Verificar também os cartões sem medições e voltar sem filtros.
    const todos = page.locator('.cartoes article');
    assert.equal(await todos.count(), 6);
    for (let i = 0; i < 6; i++) {
      const item = todos.nth(i);
      const valor = await item.locator('.medida strong, .medida .ausente').innerText();
      await item.getByRole('link').click();
      const resumo = page.locator('.totais-relatorio');
      await resumo.waitFor();
      const valores = await resumo.locator('dd').allInnerTexts();
      assert.ok(valores.includes(valor), valor + ' em ' + valores.join(', '));
      await page.getByRole('button', { name: 'Limpar filtros' }).click();
      await page.waitForURL((url) => url.search === '' && url.pathname.startsWith('/relatorios/'));
      await resumo.waitFor();
      await page.getByRole('link', { name: 'Painel', exact: true }).click();
      await cartao.locator('.medida strong').waitFor();
    }
    // A mesma contagem no cartão, na lista e no arquivo.
    await cartao.getByRole('link', { name: 'Ver registros de Animais ativos' }).click();
    const totais = page.locator('.totais-relatorio');
    await totais.waitFor();
    assert.match(await totais.innerText(), new RegExp('Registros\\s+' + ativos + '\\s'));
    await page.getByText('Página 1 de 2').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'relatorio-computador.png'), fullPage: true });
    const [arquivo] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar CSV' }).click(),
    ]);
    await page.getByText(`Arquivo gerado com ${ativos} linhas.`).waitFor();
    assert.match(arquivo.suggestedFilename(), /^relatorio-rebanho-\d{4}-\d\d-\d\d\.csv$/);
    const linhas = (await readFile(await arquivo.path(), 'utf8')).trimEnd().split('\r\n');
    assert.equal(linhas.length - 1, ativos);
    assert.ok(linhas.some((l) => l.startsWith('0071;"Relatório; ""um""";Fêmea')));
    const [registro] = await db
      .select()
      .from(auditoria)
      .where(eq(auditoria.acao, 'EXPORTACAO'))
      .orderBy(desc(auditoria.instante))
      .limit(1);
    assert.equal(registro.detalhes?.linhas, ativos);
    await page.getByRole('button', { name: 'Próxima' }).click();
    await page.getByText('Página 2 de 2').waitFor();
    // O filtro fica no endereço e sobrevive ao recarregar.
    await page.getByRole('link', { name: 'Leite', exact: true }).click();
    await page.getByLabel('Medida').selectOption('ANIMAIS');
    await page.getByLabel('Medição').selectOption('SEM_DADO');
    await page.getByLabel('Brinco ou nome').fill('r10');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await page.getByRole('cell', { name: 'Sem medição' }).first().waitFor();
    assert.match(await totais.innerText(), /Animais sem medição\s+10/);
    assert.match(await totais.innerText(), /Leite individual\s+Sem medição/);
    await page.reload();
    await page.getByRole('cell', { name: 'Sem medição' }).first().waitFor();
    assert.equal(await page.getByLabel('Brinco ou nome').inputValue(), 'r10');
    // Falha ao consultar e nova tentativa.
    await page.route('**/api/v1/relatorios/estoque*', (r) => r.abort(), { times: 1 });
    await page.getByRole('navigation', { name: 'Tipos de relatório' }).getByText('Estoque').click();
    await page.getByRole('alert').getByRole('button', { name: 'Tentar novamente' }).click();
    await totais.waitFor();
  } finally {
    await ctx.close();
  }
  const pdf = Buffer.from('%PDF-1.4\n% Laudo fictício\n%%EOF\n');
  const campo = await abrir('campo@example.test', {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const { page } = campo;
    await page.goto(endereco + '/rebanho?ficha=' + ficha.id);
    await page.getByText('Nenhum documento anexado.').waitFor();
    const anexar = page.getByLabel('Anexar documento');
    await anexar.setInputFiles({
      name: 'falso.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('<html>'),
    });
    await page.getByRole('alert').filter({ hasText: 'não corresponde à extensão' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Tentar novamente' }).count(), 0);
    // A rede cai no envio. A tela mantém o arquivo para repetir.
    await page.route('**/api/v1/documentos?*', (r) => r.abort(), { times: 1 });
    await anexar.setInputFiles({ name: 'laudo.pdf', mimeType: 'application/pdf', buffer: pdf });
    await page.getByRole('alert').filter({ hasText: 'laudo.pdf não foi confirmado.' }).waitFor();
    await page.getByRole('button', { name: 'Tentar novamente' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(evidencias, 'documentos-falha-celular.png') });
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await page.getByText('laudo.pdf foi anexado.').waitFor();
    const [baixado] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Baixar laudo.pdf' }).click(),
    ]);
    assert.equal(baixado.suggestedFilename(), 'laudo.pdf');
    assert.deepEqual(await readFile(await baixado.path()), pdf);
    await page.screenshot({ path: resolve(evidencias, 'documentos-celular.png') });
    for (const rota of ['/painel', '/relatorios/reproducao', '/relatorios/leite']) {
      await page.goto(endereco + rota);
      await page.locator(rota === '/painel' ? '.cartoes' : '.totais-relatorio').waitFor();
      const [largura, visivel] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      assert.ok(largura <= visivel, rota);
      await page.screenshot({
        path: resolve(evidencias, rota.slice(1).replace('/', '-') + '-celular.png'),
        fullPage: true,
      });
    }
    assert.equal(await page.getByRole('button', { name: 'Exportar CSV' }).count(), 0);
  } finally {
    await campo.ctx.close();
  }
  const leitor = await abrir('consulta@example.test', { viewport: { width: 1280, height: 900 } });
  try {
    const { page } = leitor;
    await page.goto(endereco + '/rebanho?ficha=' + ficha.id);
    await page.getByText('Seu perfil não acessa documentos anexados.').waitFor();
    assert.equal(await page.getByLabel('Anexar documento').count(), 0);
    // Mesmo com o identificador em mãos, o endereço direto é negado.
    const { rows } = await pool.query('select id from documentos where animal_id = $1', [ficha.id]);
    const direto = await page.request.get(`${endereco}/api/v1/documentos/${rows[0].id}/arquivo`);
    assert.equal(direto.status(), 403);
    assert.ok(!(await direto.text()).includes('laudo'));
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByRole('link', { name: 'Painel' }).click();
    await page.getByRole('article', { name: 'Animais ativos' }).waitFor();
  } finally {
    await leitor.ctx.close();
  }
  assert.deepEqual(erros, []);
});
test('piloto | operador registra e vê como pedir correção; administrador confere a auditoria', async () => {
  const { animais } = await import('../../src/plataforma/schema.js');
  const [{ id: animalId }] = await base.banco.db
    .insert(animais)
    .values({ brinco: '0808', nome: 'Piloto', sexo: 'F' })
    .returning();
  const erros: string[] = [];
  const abrir = async (conta: string, opcoes: Parameters<Browser['newContext']>[0]) => {
    const ctx = await browser.newContext({ locale: 'pt-BR', ...opcoes });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => erros.push(e.message));
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(conta);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL('**/rebanho');
    return { ctx, page };
  };
  const campo = await abrir('campo@example.test', {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const { page } = campo;
    await page.getByLabel('Brinco ou nome do animal').fill('0808');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir ficha 0808' }).click();
    await page.getByRole('button', { name: 'Saúde', exact: true }).click();
    await page.getByRole('button', { name: 'Nova ocorrência' }).click();
    await page.getByLabel('Descrição').fill('Observação fictícia do piloto');
    await page.getByLabel('Quem observou').fill('Tratador fictício');
    await page.getByRole('button', { name: 'Salvar ocorrência' }).click();
    await page.getByText('Observação fictícia do piloto').waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await page.getByRole('heading', { name: 'Como corrigir um registro' }).waitFor();
    await page.screenshot({ path: resolve(evidencias, 'ajuda-celular.png') });
    await page.getByRole('button', { name: 'Entendi' }).click();
    await page.getByText(/Caderno Rural · versão \d+\.\d+\.\d+/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.getByRole('link', { name: 'Usuários' }).count(), 0);
    await page.goto(endereco + '/auditoria');
    await page.waitForURL('**/rebanho');
    assert.equal((await campo.ctx.request.get(endereco + '/api/v1/auditoria')).status(), 403);
    // Uma versão nova no servidor avisa quem ainda usa a tela antiga.
    await page.route('**/api/v1/animais?*', async (rota) => {
      const r = await rota.fetch();
      await rota.fulfill({ response: r, headers: { ...r.headers(), 'x-versao': '99.0.0' } });
    });
    await page.getByLabel('Situação dos animais').selectOption('arquivados');
    await page.getByText('Uma versão nova foi instalada.').waitFor();
  } finally {
    await campo.ctx.close();
  }
  await base.banco.pool.query(
    `insert into auditoria (autor_id, entidade, entidade_id, acao, motivo, detalhes)
     select id, 'animais', $1, 'CORRECAO', 'Conferência com o caderno',
       '{"antes":{"nome":null,"versao":1},"depois":{"nome":"Piloto","versao":2}}'
     from usuarios where email = $2`,
    [animalId, email],
  );
  const { ctx, page } = await abrir(email, { viewport: { width: 1280, height: 900 } });
  try {
    // A primeira consulta falha e a tela permite repetir.
    let falhar = true;
    await page.route('**/api/v1/auditoria*', (rota) =>
      falhar ? rota.abort('connectionreset') : rota.continue(),
    );
    await page.getByRole('link', { name: 'Usuários' }).click();
    await page.getByRole('link', { name: 'Auditoria' }).click();
    await page.getByRole('alert').getByText('Não foi possível conectar').waitFor();
    falhar = false;
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await page.getByRole('article').first().waitFor();
    await page.getByLabel('Tipo de registro').selectOption('ocorrencias');
    await page.getByLabel('Autor').selectOption({ label: 'Operador móvel' });
    await page.getByRole('button', { name: 'Filtrar' }).click();
    const evento = page.getByRole('article').filter({ hasText: 'Ocorrência de saúde · Cadastro' });
    await evento.first().waitFor();
    assert.match(await evento.first().innerText(), /Operador móvel/);
    await page.goto(endereco + '/auditoria?entidade=animais&entidadeId=' + animalId);
    await page.getByText('nome: vazio → Piloto').waitFor();
    await page.getByText('Mostrando um único registro.').waitFor();
    await page.screenshot({ path: resolve(evidencias, 'auditoria-computador.png'), fullPage: true });
    await page.getByRole('link', { name: /^Abrir ficha/ }).click();
    await page.getByRole('heading', { name: 'Brinco 0808' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(endereco + '/auditoria');
    await page.getByRole('article').first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: resolve(evidencias, 'auditoria-celular.png') });
    assert.deepEqual(erros, []);
  } finally {
    await ctx.close();
  }
});
test('S1-14 P1 | celular, consulta por brinco, permissão e sessão expirada', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.goto(endereco);
    await page.getByRole('heading', { name: 'Acesse sua conta' }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: resolve(evidencias, 'entrada-celular.png') });
    await page.getByLabel('E-mail', { exact: true }).fill('campo@example.test');
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.getByRole('button', { name: 'Cadastrar animal' }).click();
    await page.getByLabel('Brinco', { exact: true }).fill('0019');
    await page.getByLabel('Nome (opcional)').fill('Aurora');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await page.getByRole('heading', { name: 'Brinco 0019' }).waitFor();
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    await page.getByLabel('Brinco ou nome do animal').fill('0019');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir ficha 0019' }).click();
    await page.getByRole('heading', { name: 'Brinco 0019' }).waitFor();
    await page.getByRole('dialog').getByText('Aurora', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Corrigir ficha' }).count(), 0);
    await page.screenshot({ path: resolve(evidencias, 'ficha-celular.png') });
    await page.getByRole('button', { name: 'Fechar ficha' }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // O brinco identifica o animal e precisa caber em uma linha.
    const brinco = await page.getByRole('button', { name: '0019', exact: true }).boundingBox();
    assert.ok(brinco && brinco.height < 45);
    await page.screenshot({ path: resolve(evidencias, 'lista-celular.png') });
    assert.equal((await ctx.request.get(endereco + '/api/v1/usuarios')).status(), 403);
    await base.banco.pool.query("update sessoes set expira_em=now()-interval '1 second'");
    await page.getByLabel('Situação dos animais').selectOption('arquivados');
    await page.getByRole('heading', { name: 'Acesse sua conta' }).waitFor();
    await page.getByText('Sua sessão expirou. Entre novamente.').waitFor();
  } finally {
    await ctx.close();
  }
});

test('S2-15, S4-16, S5-06, S8-10 | busca, painel e novas tentativas no celular', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  const botao = (name: string) => page.getByRole('button', { name, exact: true });
  const busca = page.getByLabel('Brinco ou nome do animal');
  const modal = page.getByRole('dialog');
  const abrir = async () => {
    await busca.fill('0047');
    await botao('Buscar').click();
    await page.getByText('1 animal', { exact: true }).waitFor();
    await botao('Abrir ficha 0047').click();
    await modal.getByRole('heading', { name: 'Brinco 0047' }).waitFor();
  };
  try {
    // Cenário independente das outras telas. Somente dados fictícios na base de ensaio.
    await base.banco.pool.query(`truncate animais,fornecedores cascade;
 insert into animais(brinco,nome,sexo) values('0047','Mimosa','F'),('0052','Lua','F'),('0053','Flor','F');
 insert into lactacoes(animal_id,inicio) select id,'2026-01-01' from animais where brinco in ('0047','0052');
 insert into lactacoes_pendentes(animal_id,informada_em,fonte) select id,'2026-01-01','Caderno' from animais where brinco='0053'`);
    await page.goto(endereco);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await botao('Entrar').click();
    await page.getByLabel('Sexo dos animais').selectOption('F');
    await abrir();
    await modal.getByText('Mimosa', { exact: true }).waitFor();
    await botao('Corrigir ficha').click();
    await page.getByLabel('Nome (opcional)').fill('Mimosa II');
    await page.getByLabel('Motivo da correção').fill('Conferência');
    await botao('Salvar ficha').click();
    await page.getByText('Ficha atualizada.').waitFor();
    await botao('Fechar ficha').click();
    assert.equal(await busca.inputValue(), '0047');
    assert.equal(await page.getByLabel('Sexo dos animais').inputValue(), 'F');
    await page.getByRole('row').filter({ hasText: '0047' }).getByText('Mimosa II').waitFor();
    await page.reload();
    await abrir();
    await modal.getByText('Mimosa II', { exact: true }).waitFor();
    await botao('Produção').click();
    await modal.getByText(/registrados em 0 dias/).waitFor();
    await page.route('**/producoes?*', (r) => r.abort(), { times: 1 });
    await botao('Ficha').click();
    await botao('Produção').click();
    await modal.getByRole('alert').getByText('Tentar novamente').waitFor();
    assert.equal(await modal.getByText(/registrados em 0 dias/).count(), 0);
    await modal.getByText('Tentar novamente').click();
    await modal.getByText(/registrados em 0 dias/).waitFor();
    const lotes = await base.banco.pool
      .query(`with a as (insert into animais(origem,nome,sexo) values('EXTERNO','Raio','M') returning id),
 t as (insert into touros(animal_id,central,codigo) select id,'Central','CT' from a returning id),
 f as (insert into fornecedores(nome) values('Ensaio') returning id)
 insert into lotes(touro_id,fornecedor_id,codigo,localizacao,custo_situacao,custo_centavos)
 select t.id,f.id,codigo,'A',situacao::situacao_custo,custo from t,f,(values ('L1','DESCONHECIDO',null),('L2','INFORMADO',0)) v(codigo,situacao,custo) returning id,codigo`);
    for (const l of lotes.rows) {
      await page.goto(endereco + '/estoque/lotes/' + l.id);
      await page
        .locator('dd')
        .filter({ hasText: l.codigo === 'L1' ? 'Desconhecido' : /R\$\s*0,00/ })
        .waitFor();
    }
  } finally {
    await ctx.close();
  }
});
