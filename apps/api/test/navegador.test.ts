import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer, type AddressInfo } from 'node:net';
import type { Express } from 'express';
import { chromium, type Browser } from 'playwright';
import type { criarApp } from '../src/app';
import type { prepararBase } from './base';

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
  const { prepararBase } = await import('./base.js');
  const { criarApp } = await import('../src/app.js');
  const { UsuariosService } = await import('../src/modulos/identidade/usuarios.service.js');
  base = await prepararBase();
  await new UsuariosService(base.banco).criar({
    nome: 'Administração de teste',
    email,
    senha,
    perfil: 'ADMIN',
  });
  const { usuarios } = await import('../src/plataforma/schema.js');
  const { senhaHash } = await import('../src/modulos/identidade/tokens.js');
  await base.banco.db.insert(usuarios).values({
    nome: 'Operador móvel',
    email: 'campo@example.test',
    perfil: 'OPERADOR',
    senhaHash: await senhaHash(senha),
  });
  app = await criarApp();
  const pasta = resolve('dist/web/browser');
  app.useStaticAssets(pasta);
  const servidor: Express = app.getHttpAdapter().getInstance();
  servidor.get(
    ['/entrar', '/rebanho', '/usuarios', '/tanque', '/importacao', '/importacao/:id'],
    (_req, res) => {
      res.sendFile(resolve(pasta, 'index.html'));
    },
  );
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
    await page.getByText('52,50 L registrados em 2 dias de 3.').waitFor();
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
    await page.getByText('Em lactação hoje: 1 com período documentado · 1 a confirmar').waitFor();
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
test('celular | consulta por brinco, permissão e sessão expirada', async () => {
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
