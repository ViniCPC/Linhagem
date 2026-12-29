import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, resource } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { formatarDia, hoje, somarDias } from '../../shared/medidas';
import { formatarValor, lerFiltros, type Painel } from '../relatorios/tipos';
@Component({ imports: [RouterLink], templateUrl: './painel.html' })
export class PaginaPainel {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly endereco = toSignal(inject(ActivatedRoute).queryParams, { requireSync: true });
  readonly mensagem = mensagem;
  readonly dia = formatarDia;
  readonly valor = formatarValor;
  readonly hoje = hoje();
  readonly de = computed(() => this.endereco()['de'] ?? somarDias(this.ate(), -29));
  readonly ate = computed(() => this.endereco()['ate'] ?? this.hoje);
  readonly painel = resource({
    params: () => ({ de: this.de(), ate: this.ate() }),
    loader: ({ params }) => firstValueFrom(this.http.get<Painel>(api + '/painel', { params })),
  });
  filtrar(evento: Event) {
    evento.preventDefault();
    void this.router.navigate([], { queryParams: lerFiltros(evento.target) });
  }
}
