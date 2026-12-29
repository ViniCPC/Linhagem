import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { count, desc, eq } from 'drizzle-orm';
import { open } from 'node:fs/promises';
import { Banco } from '../../plataforma/banco';
import { falha, type Pedido } from '../../plataforma/http';
import { animais, documentos, lotes, usuarios } from '../../plataforma/schema';
import { auditar } from '../auditoria/auditoria';
import { confirmarEscrita } from '../identidade/usuarios.service';
import { caminho, limparInterrompidos, receber } from './armazenamento';
import { EnviarDocumento, ListarDocumentos } from './dto';

const aceitos = ['application/pdf', 'image/jpeg', 'image/png', 'application/octet-stream'];
const metadados = {
  id: documentos.id,
  animalId: documentos.animalId,
  loteId: documentos.loteId,
  nome: documentos.nome,
  tipo: documentos.tipo,
  tamanho: documentos.tamanho,
  sha256: documentos.sha256,
  criadoEm: documentos.criadoEm,
};

@Injectable()
export class DocumentosService implements OnApplicationBootstrap {
  constructor(private readonly banco: Banco) {}
  onApplicationBootstrap() {
    return limparInterrompidos();
  }
  /** O documento pertence a um animal ou a um lote, que precisa existir. */
  private async conferirVinculo({ animalId, loteId }: { animalId?: string; loteId?: string }) {
    if (!animalId === !loteId)
      throw falha(400, 'VINCULO_INVALIDO', 'Informe um animal ou um lote.', 'animalId');
    const { db } = this.banco;
    const [dono] = animalId
      ? await db.select({ id: animais.id }).from(animais).where(eq(animais.id, animalId))
      : await db.select({ id: lotes.id }).from(lotes).where(eq(lotes.id, loteId!));
    if (!dono)
      throw animalId
        ? falha(404, 'ANIMAL_AUSENTE', 'Animal não encontrado.')
        : falha(404, 'LOTE_AUSENTE', 'Lote não encontrado.');
    return animalId ? eq(documentos.animalId, animalId) : eq(documentos.loteId, loteId!);
  }
  async listar(q: ListarDocumentos) {
    const onde = await this.conferirVinculo(q);
    return this.banco.db.transaction(
      async (tx) => {
        const itens = await tx
          .select({ ...metadados, autor: usuarios.nome })
          .from(documentos)
          .innerJoin(usuarios, eq(documentos.autorId, usuarios.id))
          .where(onde)
          .orderBy(desc(documentos.criadoEm), desc(documentos.id))
          .limit(q.limite)
          .offset((q.pagina - 1) * q.limite);
        const [{ total }] = await tx.select({ total: count() }).from(documentos).where(onde);
        return { itens, total, pagina: q.pagina, limite: q.limite };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async enviar(q: EnviarDocumento, req: Pedido) {
    if (!aceitos.includes((req.get('content-type') ?? '').split(';')[0].trim().toLowerCase()))
      throw falha(415, 'TIPO_RECUSADO', 'Envie o arquivo PDF, JPEG ou PNG no corpo da requisição.');
    await this.conferirVinculo(q);
    const recebido = await receber(req, q.nome);
    try {
      return await this.banco.db.transaction(async (tx) => {
        await confirmarEscrita(tx, req, ['ADMIN', 'OPERADOR']);
        const [novo] = await tx
          .insert(documentos)
          .values({ ...q, ...recebido.dados, autorId: req.ator.id })
          .onConflictDoNothing()
          .returning(metadados);
        if (!novo)
          throw falha(409, 'DOCUMENTO_REPETIDO', 'Este arquivo já está anexado aqui.', 'arquivo');
        await auditar(tx, req.ator.id, 'documentos', novo.id, 'CADASTRO', 'Documento anexado', {
          depois: novo,
        });
        // O arquivo assume o nome definitivo antes da confirmação. Uma falha não deixa registro sem arquivo.
        await recebido.guardar();
        return { ...novo, autor: req.ator.nome };
      });
    } catch (erro) {
      // Se a conexão cair na confirmação, o registro pode existir. Na dúvida, o arquivo permanece.
      const registro = await this.banco.db
        .select({ id: documentos.id })
        .from(documentos)
        .where(eq(documentos.chave, recebido.dados.chave))
        .catch(() => null);
      await recebido.desfazer(registro?.length === 0);
      throw erro;
    }
  }
  async abrir(id: string) {
    const [documento] = await this.banco.db.select().from(documentos).where(eq(documentos.id, id));
    if (!documento) throw falha(404, 'DOCUMENTO_AUSENTE', 'Documento não encontrado.');
    const arquivo = await open(caminho(documento.chave)).catch(() => null);
    if (arquivo && (await arquivo.stat()).size === documento.tamanho)
      return { documento, conteudo: arquivo.createReadStream() };
    await arquivo?.close();
    console.error(JSON.stringify({ documentoId: id, falha: 'arquivo ausente ou alterado' }));
    throw falha(
      503,
      'ARQUIVO_INDISPONIVEL',
      'O arquivo não está disponível. Avise quem administra o sistema.',
    );
  }
}
