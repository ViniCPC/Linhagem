import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, expect } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:https';
import { type AddressInfo } from 'node:net';
import { once } from 'node:events';
import { generate } from 'selfsigned';
import request, { type Response } from 'supertest';
import { criarApp } from '../../src/app';
import { origem } from '../../src/plataforma/config';
import { UsuariosService } from '../../src/modulos/identidade/usuarios.service';
import { prepararBase } from '../base';

type Sessao = { cookie: string; csrf: string; id: string };
const senha = randomBytes(24).toString('hex');
const administrador = { nome: 'Admin', email: 'admin@example.test', perfil: 'ADMIN' as const, senha };
const operador = { nome: 'Campo', email: 'campo@example.test', perfil: 'OPERADOR', senha };
const consulta = { nome: 'Leitura', email: 'leitura@example.test', perfil: 'CONSULTA', senha };
const ficha = { brinco: '0047', nome: 'Mimosa', sexo: 'F', nascimento: null };
let base: Awaited<ReturnType<typeof prepararBase>>;
let app: Awaited<ReturnType<typeof criarApp>>;
let servidor: Server;
let cliente: ReturnType<typeof request>;
let certificado: string;
let admin: Sessao;
let campo: Sessao;
let leitura: Sessao;

beforeAll(async () => {
  const chaves = await generate([{ name: 'commonName', value: '127.0.0.1' }], {
    algorithm: 'sha256',
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }] }],
  });
  certificado = chaves.cert;
  base = await prepararBase();
  app = await criarApp({ servirInterface: false });
  await app.init();
  servidor = createServer(
    { key: chaves.private, cert: certificado },
    app.getHttpAdapter().getInstance(),
  );
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  cliente = request(origem + ':' + (servidor.address() as AddressInfo).port + '/api/v1');
});

afterAll(async () => {
  if (servidor?.listening) {
    servidor.close();
    await once(servidor, 'close');
  }
  await app?.close();
  await base?.fechar();
});

function cookie(r: Response, nome: string) {
  const cookies: unknown = r.headers['set-cookie'];
  if (!Array.isArray(cookies)) throw new Error('Resposta sem cookies.');
  const linha = cookies.find((c) => c.startsWith(nome + '='));
  if (!linha) throw new Error('Cookie ausente: ' + nome);
  return linha;
}
function ler(rota: string, s?: Sessao) {
  const req = cliente.get(rota).ca(certificado);
  return s ? req.set('Cookie', s.cookie) : req;
}
function escrever(rota: string, s: Sessao, dados: object, metodo: 'post' | 'patch' | 'put' = 'post') {
  return cliente[metodo](rota)
    .ca(certificado)
    .set('Origin', origem)
    .set('Cookie', s.cookie)
    .set('X-CSRF-Token', s.csrf)
    .send(dados);
}
async function autenticar(email: string, segredo = senha) {
  const desafio = await ler('/auth/csrf').expect(200);
  return cliente
    .post('/auth/login')
    .ca(certificado)
    .set('Origin', origem)
    .set('Cookie', cookie(desafio, '__Host-entrada').split(';')[0])
    .set('X-CSRF-Token', desafio.body.csrfToken)
    .send({ email, senha: segredo });
}
async function entrar(email: string): Promise<Sessao> {
  const resposta = await autenticar(email);
  expect(resposta.status).toBe(200);
  return {
    cookie: cookie(resposta, '__Host-rebanho').split(';')[0],
    csrf: resposta.headers['x-csrf-token'],
    id: resposta.body.id,
  };
}
beforeEach(async () => {
  // Apenas no banco descartável deste processo. A tabela de migrações fica intacta.
  await base.banco.pool.query('truncate usuarios, animais, fornecedores, tentativas_login cascade');
  await new UsuariosService(base.banco).criar(administrador);
  admin = await entrar(administrador.email);
  for (const dados of [operador, consulta]) await escrever('/usuarios', admin, dados).expect(201);
  campo = await entrar(operador.email);
  leitura = await entrar(consulta.email);
});

export function cartoes(painel: { cartoes: { codigo: string; valor: number | string | null }[] }) {
  return Object.fromEntries(painel.cartoes.map((c) => [c.codigo, c.valor]));
}
export type { Sessao };
export {
  admin,
  campo,
  leitura,
  app,
  base,
  certificado,
  cliente,
  ficha,
  senha,
  entrar,
  ler,
  escrever,
  autenticar,
  cookie,
  administrador,
  operador,
  consulta,
};
