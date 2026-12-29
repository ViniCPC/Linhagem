import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { criarApp } from '../../src/app';
import { UsuariosService } from '../../src/modulos/identidade/usuarios.service';
import { prepararBase } from './base';
import { criarCliente, type Credencial } from './cliente';

/** Sobe a API em uma base própria, com uma conta de cada perfil. */
export async function prepararApi() {
  const senha = randomBytes(24).toString('hex');
  const base = await prepararBase();
  let app: Awaited<ReturnType<typeof criarApp>> | undefined;
  async function fechar() {
    await app?.close();
    await base.fechar();
  }
  try {
    await new UsuariosService(base.banco).criar({
      nome: 'Administração',
      email: 'admin@example.test',
      senha,
      perfil: 'ADMIN',
    });
    app = await criarApp();
    await app.listen(0, '127.0.0.1');
    const url = 'http://127.0.0.1:' + (app.getHttpServer().address() as AddressInfo).port + '/api/v1';
    const { requisitar, login } = criarCliente(url, senha);
    const admin = await login('admin@example.test');
    const conta = async (nome: string, perfil: string) => {
      const email = nome.toLowerCase() + '@example.test';
      const r = await requisitar('/usuarios', 'POST', admin, { nome, email, senha, perfil });
      assert.equal(r.status, 201);
      return login(email);
    };
    const operador = await conta('OPERADOR', 'OPERADOR');
    const consulta = await conta('CONSULTA', 'CONSULTA');
    const enviar = async (
      rota: string,
      metodo: string,
      corpo: object | undefined,
      status: number,
      quem: Credencial = admin,
    ) => {
      const r = await requisitar(rota, metodo, quem, corpo);
      const json = await r.json();
      assert.equal(r.status, status, JSON.stringify(json));
      return json;
    };
    const criar = (corpo: object, status = 201) => enviar('/animais', 'POST', corpo, status, operador);
    return { url, senha, base, requisitar, conta, enviar, criar, admin, operador, consulta, fechar };
  } catch (e) {
    await fechar();
    throw e;
  }
}
export type Api = Awaited<ReturnType<typeof prepararApi>>;
