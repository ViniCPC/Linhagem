import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Request } from 'express';
import { pastaArquivos } from '../../plataforma/config';
import { falha } from '../../plataforma/http';
import type { TipoDocumento } from '../../plataforma/schema';

export const limiteArquivo = 10 * 1024 * 1024;
const jpeg = { tipo: 'image/jpeg', assinatura: Buffer.from([0xff, 0xd8, 0xff]) } as const;
const formatos: Record<string, { tipo: TipoDocumento; assinatura: Buffer }> = {
  pdf: { tipo: 'application/pdf', assinatura: Buffer.from('%PDF-') },
  jpg: jpeg,
  jpeg,
  png: {
    tipo: 'image/png',
    assinatura: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
};
const recusar = (codigo: string, mensagem: string) => falha(400, codigo, mensagem, 'arquivo');
const formatoDe = (nome: string) => {
  const extensao = /\.([^.]+)$/.exec(nome)?.[1].toLowerCase() ?? '';
  return Object.hasOwn(formatos, extensao) ? formatos[extensao] : undefined;
};
const temporarios = () => join(pastaArquivos(), 'recebendo');
export const caminho = (chave: string) => join(pastaArquivos(), chave);
export const descartar = (arquivo: string) => rm(arquivo, { force: true });

/** Remove envios interrompidos por uma queda da API. */
export async function limparInterrompidos() {
  const nomes = await readdir(temporarios()).catch(() => []);
  for (const nome of nomes) {
    const arquivo = join(temporarios(), nome);
    const dados = await stat(arquivo).catch(() => null);
    if (dados && dados.mtimeMs < Date.now() - 86400000) await descartar(arquivo);
  }
}
/**
 * Grava o corpo da requisição em um arquivo temporário, sem mantê-lo na memória.
 * A extensão e os primeiros bytes precisam indicar o mesmo formato.
 */
export async function receber(req: Request, nome: string) {
  const formato = formatoDe(nome);
  if (!formato) throw recusar('FORMATO_RECUSADO', 'Envie um arquivo PDF, JPEG ou PNG.');
  const grande = () => falha(413, 'ARQUIVO_GRANDE', 'O arquivo passa do limite de 10 MB.', 'arquivo');
  if (Number(req.headers['content-length'] ?? 0) > limiteArquivo) throw grande();
  const chave = randomBytes(32).toString('hex');
  const temporario = join(temporarios(), chave);
  await mkdir(temporarios(), { recursive: true, mode: 0o700 });
  const resumo = createHash('sha256');
  let tamanho = 0;
  let inicio = Buffer.alloc(0);
  const destino = await open(temporario, 'wx', 0o600);
  try {
    for await (const parte of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      tamanho += parte.length;
      if (tamanho > limiteArquivo) throw grande();
      if (inicio.length < 8) inicio = Buffer.concat([inicio, parte.subarray(0, 8)]);
      resumo.update(parte);
      await destino.writeFile(parte);
    }
    if (!tamanho) throw recusar('ARQUIVO_VAZIO', 'O arquivo está vazio.');
    if (!inicio.subarray(0, formato.assinatura.length).equals(formato.assinatura))
      throw recusar('CONTEUDO_DIVERGENTE', 'O conteúdo não corresponde à extensão do arquivo.');
    await destino.sync();
  } catch (erro) {
    await destino.close();
    await descartar(temporario);
    // Uma conexão encerrada no meio do envio não é falha da API.
    throw req.errored ? recusar('ENVIO_INTERROMPIDO', 'O envio foi interrompido.') : erro;
  }
  await destino.close();
  return {
    dados: { chave, tipo: formato.tipo, tamanho, sha256: resumo.digest('hex') },
    guardar: () => rename(temporario, caminho(chave)),
    async desfazer(semRegistro: boolean) {
      await descartar(temporario);
      if (semRegistro) await descartar(caminho(chave));
    },
  };
}
