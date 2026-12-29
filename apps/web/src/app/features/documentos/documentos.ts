import { HttpClient, HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { firstValueFrom, last, tap } from 'rxjs';
import { api, mensagem, Sessao } from '../../core/sessao';
import { baixar } from '../../shared/arquivo';
import { respondeu } from '../../shared/intencao';
import { formatarInstante, formatarTamanho } from '../../shared/medidas';
import type { Lista } from '../rebanho/animal';
interface Documento {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  autor: string;
  criadoEm: string;
}
const limite = 10 * 1024 * 1024;
const formatos: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
};
@Component({ selector: 'app-documentos', templateUrl: './documentos.html' })
export class Documentos {
  private readonly http = inject(HttpClient);
  private readonly sessao = inject(Sessao);
  readonly animalId = input<string>();
  readonly loteId = input<string>();
  readonly mensagem = mensagem;
  readonly quando = formatarInstante;
  readonly tamanho = formatarTamanho;
  readonly formatos = formatos;
  readonly permitido = computed(() => this.sessao.usuario()?.perfil !== 'CONSULTA');
  private readonly dono = computed((): Record<string, string> => {
    const animalId = this.animalId();
    return animalId ? { animalId } : { loteId: this.loteId()! };
  });
  readonly pagina = linkedSignal({ source: this.dono, computation: () => 1 });
  readonly documentos = resource({
    params: () => (this.permitido() ? { ...this.dono(), pagina: this.pagina() } : undefined),
    loader: ({ params }) =>
      firstValueFrom(
        this.http.get<Lista<Documento>>(api + '/documentos', { params: { ...params, limite: 10 } }),
      ),
  });
  readonly enviando = signal<string | null>(null);
  readonly baixando = signal('');
  readonly aviso = linkedSignal({ source: this.dono, computation: () => '' });
  /** O arquivo fica guardado quando vale a pena enviar de novo. */
  readonly falha = linkedSignal({
    source: this.dono,
    computation: (): { texto: string; arquivo?: File } | null => null,
  });
  escolher(campo: HTMLInputElement) {
    const arquivo = campo.files?.[0];
    // Limpa o campo para que escolher o mesmo arquivo dispare um novo envio.
    campo.value = '';
    if (arquivo) void this.enviar(arquivo);
  }
  async enviar(arquivo: File) {
    if (this.enviando() !== null) return;
    this.aviso.set('');
    this.falha.set(null);
    if (arquivo.size > limite)
      return this.falha.set({ texto: `${arquivo.name} passa do limite de 10 MB.` });
    const dono = this.dono();
    this.enviando.set(`Enviando ${arquivo.name}…`);
    let falha: { texto: string; arquivo?: File } | null = null;
    let aviso = '';
    try {
      await firstValueFrom(
        this.http
          .post(api + '/documentos', arquivo, {
            params: { ...dono, nome: arquivo.name },
            headers: { 'Content-Type': 'application/octet-stream' },
            observe: 'events',
            reportProgress: true,
          })
          .pipe(
            tap((e) => {
              if (e.type === HttpEventType.UploadProgress && e.total)
                this.enviando.set(
                  `Enviando ${arquivo.name}… ${Math.floor((e.loaded / e.total) * 100)}%`,
                );
            }),
            last(),
          ),
      );
      aviso = `${arquivo.name} foi anexado.`;
    } catch (e) {
      const recusado = respondeu(e) && (e as HttpErrorResponse).status < 500;
      falha = recusado
        ? { texto: `${arquivo.name}: ${mensagem(e)}` }
        : { texto: `${arquivo.name} não foi confirmado. ${mensagem(e)}`, arquivo };
    } finally {
      this.enviando.set(null);
    }
    if (dono !== this.dono()) return;
    this.falha.set(falha);
    this.aviso.set(aviso);
    this.pagina.set(1);
    this.documentos.reload();
  }
  async abrir(d: Documento) {
    this.aviso.set('');
    this.falha.set(null);
    this.baixando.set(d.id);
    try {
      await baixar(this.http, `${api}/documentos/${d.id}/arquivo`, d.nome);
    } catch (e) {
      this.falha.set({ texto: `${d.nome}: ${mensagem(e)}` });
    } finally {
      this.baixando.set('');
    }
  }
}
