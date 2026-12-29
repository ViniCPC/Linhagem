import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform, type Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Client } from 'pg';
import { versao } from './config';
import { concederAcesso, situacaoDoEsquema } from './esquema';

/** Erro com mensagem escrita para quem opera o sistema. */
export class Aviso extends Error {}
// Sessões e tentativas de entrada não vão para a cópia. Quem restaura entra de novo.
const efemeras = ['sessoes', 'tentativas_login'];
const nomeCopia = /^\d{4}-\d{2}-\d{2}T\d{6}Z$/;
type Arquivo = { chave: string; sha256: string; tamanho: number };
type Retrato = {
  /** Quantidade de linhas e resumo do conteúdo de cada tabela. */
  tabelas: Record<string, { linhas: number; resumo: string | null }>;
  estoque: { doses: number; extrato: number; divergentes: number };
};
export type Manifesto = Retrato & {
  formato: 1;
  versao: string;
  esquema: { aplicadas: number; ultima: string | null };
  inicio: string;
  duracaoMs: number;
  banco: { sha256: string; tamanho: number };
  documentos: Arquivo[];
};
export type Local = { url: string; arquivos: string };

/** Pasta dos programas do PostgreSQL. Vazia, vale o PATH. */
export function pastaPg() {
  const windows = 'C:/Program Files/PostgreSQL/18/bin';
  return process.env.PG_BIN || (process.platform === 'win32' && existsSync(windows) ? windows : '');
}
/** Chama pg_dump ou pg_restore. A senha vai pelo ambiente, fora da lista de processos. */
async function ferramenta(
  nome: 'pg_dump' | 'pg_restore',
  url: string,
  argumentos: string[],
  ligar: (processo: { entrada: Writable; saida: Readable }) => Promise<unknown>,
) {
  const { hostname, port, username, password, pathname } = new URL(url);
  const processo = spawn(
    pastaPg() ? join(pastaPg(), nome) : nome,
    [
      ...argumentos,
      '--no-owner',
      '--no-privileges',
      `--dbname=${decodeURIComponent(pathname.slice(1))}`,
    ],
    {
      env: {
        ...process.env,
        PGHOST: hostname,
        PGPORT: port || '5432',
        PGUSER: decodeURIComponent(username),
        PGPASSWORD: decodeURIComponent(password),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let erros = '';
  processo.stderr.on('data', (d: Buffer) => (erros = (erros + d.toString()).slice(-2000)));
  const fim = new Promise<void>((ok, falhou) => {
    processo.on('error', () =>
      falhou(
        new Aviso(`${nome} não foi encontrado. Instale o cliente do PostgreSQL 18 ou defina PG_BIN.`),
      ),
    );
    processo.on('close', (codigo) =>
      codigo === 0 ? ok() : falhou(new Aviso(`${nome} terminou com erro.\n${erros.trim()}`)),
    );
  });
  // O término do processo explica melhor a falha do que a interrupção do fluxo.
  const fluxo = ligar({ entrada: processo.stdin, saida: processo.stdout }).catch((e: unknown) => e);
  await fim;
  const interrompido = await fluxo;
  if (interrompido instanceof Error) throw interrompido;
}
/** Copia enquanto calcula tamanho e resumo. */
async function gravar(origem: Readable, destino: Writable) {
  const resumo = createHash('sha256');
  let tamanho = 0;
  const medir = new Transform({
    transform(parte: Buffer, _codificacao, seguir) {
      resumo.update(parte);
      tamanho += parte.length;
      seguir(null, parte);
    },
  });
  await pipeline(origem, medir, destino);
  return { sha256: resumo.digest('hex'), tamanho };
}
async function medir(arquivo: string) {
  const resumo = createHash('sha256');
  let tamanho = 0;
  for await (const parte of createReadStream(arquivo) as AsyncIterable<Buffer>) {
    resumo.update(parte);
    tamanho += parte.length;
  }
  return { sha256: resumo.digest('hex'), tamanho };
}
const confere = async (arquivo: string, esperado: { sha256: string; tamanho: number }) => {
  const lido = await medir(arquivo).catch(() => null);
  return lido?.sha256 === esperado.sha256 && lido.tamanho === esperado.tamanho;
};
async function comBanco<T>(url: string, usar: (cliente: Client) => Promise<T>) {
  const cliente = new Client({ connectionString: url });
  cliente.on('error', () => {});
  await cliente.connect();
  try {
    await cliente.query("set timezone to 'UTC'");
    return await usar(cliente);
  } finally {
    await cliente.end();
  }
}
async function retratar(cliente: Client): Promise<Retrato> {
  const { rows } = await cliente.query<{ nome: string }>(
    `select tablename as nome from pg_tables where schemaname = 'public'
     and tablename <> all($1) order by tablename`,
    [efemeras],
  );
  const tabelas: Retrato['tabelas'] = {};
  for (const { nome } of rows) {
    const { rows: linhas } = await cliente.query(
      `select count(*)::int as linhas, md5(string_agg(m, '' order by m)) as resumo
       from (select md5(t::text) as m from public."${nome}" t) x`,
    );
    tabelas[nome] = linhas[0];
  }
  if (!tabelas.lotes) return { tabelas, estoque: { doses: 0, extrato: 0, divergentes: 0 } };
  const { rows: estoque } = await cliente.query(`
    select coalesce(sum(saldo), 0)::int as doses, coalesce(sum(extrato), 0)::int as extrato,
      (count(*) filter (where saldo <> extrato))::int as divergentes
    from (select l.saldo, coalesce((select sum(variacao) from movimentos where lote_id = l.id), 0) as extrato
      from lotes l) x`);
  return { tabelas, estoque: estoque[0] };
}
const listarDocumentos = async (cliente: Client) =>
  (await cliente.query<Arquivo>('select chave, sha256, tamanho from documentos order by chave')).rows;

export async function listarCopias(pasta: string) {
  const nomes = (await readdir(pasta).catch(() => [])).filter((n) => nomeCopia.test(n)).sort();
  return nomes.map((nome) => join(pasta, nome));
}
export async function lerManifesto(copia: string): Promise<Manifesto> {
  const texto = await readFile(join(copia, 'manifesto.json'), 'utf8').catch(() => {
    throw new Aviso('A pasta informada não é uma cópia completa. Falta o manifesto.');
  });
  const manifesto = JSON.parse(texto) as Manifesto;
  if (manifesto.formato !== 1) throw new Aviso('Esta versão não lê o formato da cópia.');
  return manifesto;
}
/** Confere cada arquivo da cópia com o resumo gravado no manifesto. */
export async function conferirCopia(copia: string) {
  const manifesto = await lerManifesto(copia);
  if (!(await confere(join(copia, 'banco.dump'), manifesto.banco)))
    throw new Aviso('A cópia do banco está ausente ou foi alterada.');
  for (const d of manifesto.documentos)
    if (!(await confere(join(copia, 'arquivos', d.chave), d)))
      throw new Aviso(`O documento ${d.chave.slice(0, 12)}… está ausente ou foi alterado na cópia.`);
  return manifesto;
}
/**
 * Banco e anexos do mesmo instante. A pasta só recebe o nome definitivo quando está completa,
 * e as cópias antigas só saem depois que a nova foi conferida.
 */
export async function copiar({ url, arquivos }: Local, pasta: string, manter = 14) {
  const inicio = new Date();
  const nome = inicio
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replaceAll(':', '');
  const parcial = join(pasta, nome + '.parcial');
  await mkdir(join(parcial, 'arquivos'), { recursive: true, mode: 0o700 });
  try {
    const manifesto = await comBanco(url, async (cliente): Promise<Manifesto> => {
      const { aplicadas, ultima } = await situacaoDoEsquema(cliente);
      if (!aplicadas) throw new Aviso('O banco ainda não tem estrutura para copiar.');
      // Todas as leituras abaixo e o pg_dump enxergam o mesmo instante do banco.
      await cliente.query('begin isolation level repeatable read read only');
      const { rows } = await cliente.query<{ id: string }>('select pg_export_snapshot() as id');
      let banco!: Manifesto['banco'];
      await ferramenta(
        'pg_dump',
        url,
        [
          '--format=custom',
          `--snapshot=${rows[0].id}`,
          ...efemeras.map((t) => `--exclude-table-data=public.${t}`),
        ],
        async ({ saida }) => {
          banco = await gravar(saida, createWriteStream(join(parcial, 'banco.dump'), { mode: 0o600 }));
        },
      );
      const retrato = await retratar(cliente);
      // Uma estrutura antiga pode não ter documentos. A cópia antes de migrar precisa funcionar.
      const documentos = retrato.tabelas.documentos ? await listarDocumentos(cliente) : [];
      for (const d of documentos) {
        const copiado = await gravar(
          createReadStream(join(arquivos, d.chave)),
          createWriteStream(join(parcial, 'arquivos', d.chave), { mode: 0o600 }),
        ).catch(() => null);
        if (copiado?.sha256 !== d.sha256)
          throw new Aviso(
            `O documento ${d.chave.slice(0, 12)}… está ausente ou alterado. Execute copia:conferir.`,
          );
      }
      await cliente.query('rollback');
      return {
        formato: 1,
        versao,
        esquema: { aplicadas, ultima },
        inicio: inicio.toISOString(),
        duracaoMs: Date.now() - inicio.getTime(),
        banco,
        ...retrato,
        documentos,
      };
    });
    await writeFile(join(parcial, 'manifesto.json'), JSON.stringify(manifesto, null, 2), {
      mode: 0o600,
    });
    await conferirCopia(parcial);
    const destino = join(pasta, nome);
    await rename(parcial, destino);
    const copias = await listarCopias(pasta);
    for (const antiga of copias.slice(0, Math.max(0, copias.length - Math.max(1, manter))))
      await rm(antiga, { recursive: true });
    return { destino, manifesto };
  } catch (erro) {
    await rm(parcial, { recursive: true, force: true });
    throw erro;
  }
}
/** Acusa a falta de uma cópia recente e íntegra. Serve para vigiar o agendamento. */
export async function verificarUltima(pasta: string, horas: number) {
  const ultima = (await listarCopias(pasta)).at(-1);
  if (!ultima) throw new Aviso('Não há nenhuma cópia na pasta configurada.');
  const manifesto = await conferirCopia(ultima);
  const idade = (Date.now() - Date.parse(manifesto.inicio)) / 3600000;
  if (idade > horas)
    throw new Aviso(
      `A última cópia tem ${Math.floor(idade)} horas. O limite é de ${horas}. Última cópia íntegra em ${manifesto.inicio}.`,
    );
  return { ultima, manifesto };
}
/** Restaura em um banco vazio e em uma pasta vazia. Nunca escreve sobre dados existentes. */
export async function restaurar(copia: string, { url, arquivos }: Local, papel?: string) {
  const inicio = Date.now();
  const manifesto = await conferirCopia(copia);
  await comBanco(url, async (cliente) => {
    const { rows } = await cliente.query<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace
       where c.relkind in ('r', 'v', 'S') and s.nspname not like 'pg\\_%' and s.nspname <> 'information_schema'`,
    );
    if (rows[0].n)
      throw new Aviso('O banco de destino não está vazio. Crie um banco novo para restaurar.');
  });
  if ((await readdir(arquivos).catch(() => [])).length)
    throw new Aviso('A pasta de anexos de destino não está vazia. Indique uma pasta nova.');
  await ferramenta('pg_restore', url, ['--exit-on-error', '--single-transaction'], ({ entrada }) =>
    pipeline(createReadStream(join(copia, 'banco.dump')), entrada),
  );
  await mkdir(arquivos, { recursive: true, mode: 0o700 });
  for (const d of manifesto.documentos)
    await gravar(
      createReadStream(join(copia, 'arquivos', d.chave)),
      createWriteStream(join(arquivos, d.chave), { mode: 0o600, flags: 'wx' }),
    );
  await comBanco(url, async (cliente) => {
    await cliente.query(efemeras.map((t) => `delete from ${t};`).join(' '));
    const { tabelas, estoque } = await retratar(cliente);
    for (const [nome, esperada] of Object.entries(manifesto.tabelas))
      if (tabelas[nome]?.linhas !== esperada.linhas || tabelas[nome].resumo !== esperada.resumo)
        throw new Aviso(`A tabela ${nome} difere da cópia. Não use esta restauração.`);
    if (JSON.stringify(estoque) !== JSON.stringify(manifesto.estoque))
      throw new Aviso('O estoque difere da cópia. Não use esta restauração.');
    if (papel) await concederAcesso(cliente, papel);
    await cliente.query(
      `insert into auditoria (entidade, entidade_id, acao, motivo, detalhes)
       values ('copias', $1, 'RESTAURACAO', 'Restauração de cópia de segurança', $2)`,
      [randomUUID(), { copia: manifesto.inicio, versaoDaCopia: manifesto.versao, versao }],
    );
  });
  const situacao = await conferir({ url, arquivos });
  if (situacao.ausentes.length) throw new Aviso('Há documentos sem arquivo. Não use esta restauração.');
  return { manifesto, situacao, duracaoMs: Date.now() - inicio };
}
/** Procura saldos divergentes e documentos ausentes, alterados ou sem registro. */
export async function conferir({ url, arquivos }: Local) {
  const { estoque, tabelas, documentos } = await comBanco(url, async (cliente) => ({
    ...(await retratar(cliente)),
    documentos: await listarDocumentos(cliente),
  }));
  const ausentes: string[] = [];
  for (const d of documentos) if (!(await confere(join(arquivos, d.chave), d))) ausentes.push(d.chave);
  const chaves = new Set(documentos.map((d) => d.chave));
  const semRegistro: string[] = [];
  for (const nome of await readdir(arquivos).catch(() => []))
    if (!chaves.has(nome) && (await stat(join(arquivos, nome))).isFile()) semRegistro.push(nome);
  return {
    fichas: tabelas.animais.linhas,
    documentos: documentos.length,
    estoque,
    ausentes,
    semRegistro,
  };
}
