import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem, Sessao } from '../../core/sessao';
import { Icon } from '../../shared/icon';
import { formatarDoses } from '../../shared/medidas';
import { rotulo, type Lista } from '../rebanho/animal';
import { FornecedorForm } from './fornecedor-form';
import { LoteForm } from './lote-form';
import { carregarTodos, type Fornecedor, type Lote, type Touro } from './tipos';
import { TouroForm } from './touro-form';
const abas = [
  { id: 'lotes', titulo: 'Lotes', criar: 'Criar lote' },
  { id: 'touros', titulo: 'Touros', criar: 'Cadastrar touro' },
  { id: 'fornecedores', titulo: 'Fornecedores', criar: 'Cadastrar fornecedor' },
] as const;
@Component({
  imports: [RouterLink, Icon, LoteForm, TouroForm, FornecedorForm],
  templateUrl: './estoque.html',
})
export class Estoque {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly rota = inject(ActivatedRoute);
  readonly sessao = inject(Sessao);
  readonly mensagem = mensagem;
  readonly rotulo = rotulo;
  readonly doses = formatarDoses;
  readonly abas = abas;
  // Aba e filtros ficam no endereço para o retorno da página do lote.
  private readonly endereco = toSignal(this.rota.queryParamMap, { requireSync: true });
  readonly aba = computed(() => abas.find((a) => a.id === this.endereco().get('aba')) ?? abas[0]);
  readonly touroId = computed(() => this.endereco().get('touro') ?? '');
  readonly fornecedorId = computed(() => this.endereco().get('fornecedor') ?? '');
  readonly disponivel = computed(() => this.endereco().get('disponivel') === 'true');
  readonly pagina = linkedSignal({ source: this.endereco, computation: () => 1 });
  readonly criando = linkedSignal({ source: this.aba, computation: () => false });
  readonly aviso = signal('');
  readonly touros = resource({ loader: () => carregarTodos<Touro>(this.http, '/touros') });
  readonly fornecedores = resource({
    loader: () => carregarTodos<Fornecedor>(this.http, '/fornecedores'),
  });
  readonly lotes = resource({
    params: () => ({
      pagina: this.pagina(),
      ...(this.touroId() ? { touroId: this.touroId() } : {}),
      ...(this.fornecedorId() ? { fornecedorId: this.fornecedorId() } : {}),
      ...(this.disponivel() ? { disponivel: 'true' } : {}),
    }),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Lista<Lote> & { doses: number }>(api + '/lotes', { params })),
  });
  filtrar(touro: string, fornecedor: string, disponivel: boolean) {
    void this.router.navigate([], {
      queryParams: {
        touro: touro || null,
        fornecedor: fornecedor || null,
        disponivel: disponivel || null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  iniciar() {
    this.aviso.set('');
    this.criando.set(true);
  }
  abrirLote(id: string) {
    void this.router.navigate(['/estoque/lotes', id]);
  }
  concluir(lista: { reload(): boolean }, nome: string) {
    this.criando.set(false);
    this.aviso.set(`${nome} foi cadastrado.`);
    lista.reload();
  }
}
