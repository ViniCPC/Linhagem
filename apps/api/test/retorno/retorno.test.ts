import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import { criarApp } from '../../src/app';
import { UsuariosService } from '../../src/modulos/identidade/usuarios.service';
import { situacaoDoEsquema } from '../../src/plataforma/esquema';
import { prepararBase } from '../helpers/base';
import { criarCliente } from '../helpers/cliente';

// O pacote anterior vem de scripts/versao-anterior.mjs. Nunca aponta a versão antiga à base em uso.
test('S8-15 P0 | trocar o serviço pela última versão publicada, no esquema atual', async () => {
  const anterior = resolve('.local/versao-anterior');
  const migracoes = async (pasta: string): Promise<string[]> =>
    JSON.parse(
      await readFile(resolve(pasta, 'apps/api/drizzle/meta/_journal.json'), 'utf8'),
    ).entries.map((e: { tag: string }) => e.tag);
  const antigas = await migracoes(anterior),
    atuais = await migracoes('.');
  // Uma migração publicada não muda. A versão atual só acrescenta.
  assert.deepEqual(atuais.slice(0, antigas.length), antigas);
  const novas = atuais.slice(antigas.length);
  const { referencia } = JSON.parse(await readFile(resolve(anterior, 'versao.json'), 'utf8'));
  const base = await prepararBase();
  const senha = randomUUID(),
    email = 'ensaio@example.test';
  let app: Awaited<ReturnType<typeof criarApp>> | undefined;
  const entrar = async (servico: Awaited<ReturnType<typeof criarApp>>) => {
    await servico.listen(0, '127.0.0.1');
    const url =
      'http://127.0.0.1:' + (servico.getHttpServer().address() as AddressInfo).port + '/api/v1';
    const { login, requisitar } = criarCliente(url, senha);
    assert.equal((await requisitar('/saude')).status, 200);
    const conta = await login(email);
    return async (rota: string, corpo?: object) => {
      const res = await requisitar(rota, corpo ? 'POST' : 'GET', conta, corpo, {
        'idempotency-key': randomUUID(),
      });
      assert.equal(res.status, corpo ? 201 : 200, rota);
      return res.json();
    };
  };
  try {
    await new UsuariosService(base.banco).criar({ nome: 'Ensaio', email, senha, perfil: 'ADMIN' });
    app = await criarApp();
    const gravar = await entrar(app);
    const matriz = await gravar('/animais', { brinco: '0047', nome: 'Mimosa', sexo: 'F' });
    const touro = await gravar('/touros', { nome: 'Raio', central: 'A', codigo: 'T1' });
    const fornecedor = await gravar('/fornecedores', { nome: 'Origem' });
    const lote = await gravar('/lotes', {
      touroId: touro.id,
      fornecedorId: fornecedor.id,
      codigo: 'L1',
      localizacao: 'A',
      custoSituacao: 'DESCONHECIDO',
    });
    const rota = '/lotes/' + lote.id + '/movimentos';
    await gravar(rota, { tipo: 'ENTRADA', quantidade: 2, motivo: 'Inventário' });
    const evento = await gravar('/inseminacoes', {
      matrizId: matriz.id,
      loteId: lote.id,
      data: '2026-01-10',
      origem: 'ATUAL',
    });
    const historico = await gravar('/animais/' + matriz.id + '/historico');
    const esquema = await situacaoDoEsquema(base.banco.pool);
    assert.equal(esquema.ultima, atuais.at(-1));
    assert.equal(esquema.desconhecidas, 0);
    const conferir = async () => {
      const { rows } = await base.banco.pool.query(
        'select exists(select 1 from lotes where not ativo) or exists(select 1 from resultados_inseminacao where retifica_id is not null) as impedir',
      );
      assert.equal(
        rows[0].impedir,
        false,
        'Versão anterior desconhece lote inativo ou retificação. Interromper retorno.',
      );
    };
    // Cada migração que a versão anterior não entende por completo tem aqui a sua conferência.
    if (novas.includes('0008_lote_retificacao')) {
      await base.banco.pool.query('update lotes set ativo=false');
      await assert.rejects(conferir(), /Interromper retorno/);
      await base.banco.pool.query('update lotes set ativo=true');
      await conferir();
    }
    const inicio = performance.now();
    await app.close();
    app = undefined;
    const antigo: typeof import('../../src/app') = await import(
      pathToFileURL(resolve(anterior, 'dist/api/src/app.js')).href
    );
    app = await antigo.criarApp();
    const usar = await entrar(app);
    assert.deepEqual(await usar('/animais/' + matriz.id), matriz);
    assert.deepEqual(await usar('/animais/' + matriz.id + '/historico'), historico);
    assert.equal((await usar('/inseminacoes/' + evento.id)).movimento.id, evento.movimento.id);
    assert.equal((await usar('/lotes/' + lote.id)).saldo, 1);
    assert.equal(
      (await usar(rota, { tipo: 'SAIDA', quantidade: 1, motivo: 'Teste após retorno' })).saldoApos,
      0,
    );
    assert.equal((await usar(rota)).total, 3);
    console.log(
      `Retorno S8-15 a ${referencia} em ${Math.round(performance.now() - inicio)} ms. ` +
        `Migrações novas: ${novas.join(', ') || 'nenhuma'}.`,
    );
  } finally {
    await app?.close();
    await base.fechar();
  }
});
