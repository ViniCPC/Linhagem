import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { api, mensagem, Sessao } from '../../core/sessao';
import { baixar } from '../../shared/arquivo';
import { formatarDia, formatarInteiro, hoje, somarDias } from '../../shared/medidas';
import { carregarTodos, type Fornecedor, type Touro } from '../estoque/tipos';
import { rotulo } from '../rebanho/animal';
import { formatarValor, lerFiltros, type Relatorio, type Valor } from './tipos';
const abas = [
  { tipo: 'rebanho', titulo: 'Rebanho' },
  { tipo: 'leite', titulo: 'Leite' },
  { tipo: 'estoque', titulo: 'Estoque' },
  { tipo: 'reproducao', titulo: 'Reprodução' },
] as const;
@Component({ imports: [RouterLink], templateUrl: './relatorios.html' })
export class Relatorios {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly rota = inject(ActivatedRoute);
  private readonly sessao = inject(Sessao);
  readonly abas = abas;
  readonly mensagem = mensagem;
  readonly rotulo = rotulo;
  readonly dia = formatarDia;
  readonly inteiro = formatarInteiro;
  readonly valor = formatarValor;
  readonly hoje = hoje();
  readonly admin = computed(() => this.sessao.usuario()?.perfil === 'ADMIN');
  readonly tipo = toSignal(this.rota.paramMap.pipe(map((p) => p.get('tipo')!)), { requireSync: true });
  /** Os filtros ficam no endereço. A tela e o CSV enviam os mesmos. */
  private readonly endereco = toSignal(this.rota.queryParams, { requireSync: true });
  readonly relatorio = resource({
    params: () => ({ tipo: this.tipo(), filtros: this.endereco() }),
    loader: ({ params: { tipo, filtros } }) =>
      firstValueFrom(this.http.get<Relatorio>(`${api}/relatorios/${tipo}`, { params: filtros })),
  });
  readonly visao = linkedSignal<string>(() => this.filtro('visao') || 'LANCAMENTOS');
  private readonly noEstoque = computed(() => this.tipo() === 'estoque' || undefined);
  readonly touros = resource({
    params: this.noEstoque,
    loader: () => carregarTodos<Touro>(this.http, '/touros'),
  });
  readonly fornecedores = resource({
    params: this.noEstoque,
    loader: () => carregarTodos<Fornecedor>(this.http, '/fornecedores'),
  });
  readonly exportando = signal(false);
  private readonly consulta = computed(() => [this.tipo(), this.endereco()]);
  readonly aviso = linkedSignal({ source: this.consulta, computation: () => '' });
  readonly falha = linkedSignal({ source: this.consulta, computation: () => '' });
  /** Valor do endereço. A resposta não mexe no formulário, que pode já estar em edição. */
  filtro(nome: string): string {
    const padrao: Record<string, string> =
      this.tipo() === 'leite' ? { de: somarDias(this.hoje, -29), ate: this.hoje } : {};
    return this.endereco()[nome] ?? padrao[nome] ?? '';
  }
  /** Ficha ou lote que originou a linha. */
  destino(linha: Record<string, Valor>) {
    if (linha['loteId']) return { rota: ['/estoque/lotes', linha['loteId']], filtros: {} };
    if (!linha['animalId']) return null;
    const aba = { leite: 'producao', reproducao: 'reproducao' }[this.tipo()];
    return { rota: ['/rebanho'], filtros: { ficha: linha['animalId'], ...(aba ? { aba } : {}) } };
  }
  readonly teto = Math.ceil;
  readonly identificador = (campo: string) =>
    campo === 'brinco' || (campo === 'lote' && this.tipo() === 'estoque');
  filtrar(evento: Event) {
    evento.preventDefault();
    void this.router.navigate([], { queryParams: lerFiltros(evento.target) });
  }
  limpar(formulario: HTMLFormElement) {
    formulario.reset();
    this.visao.set('LANCAMENTOS');
    void this.router.navigate([], { queryParams: {} });
  }
  paginar(pagina: number) {
    void this.router.navigate([], { queryParams: { pagina }, queryParamsHandling: 'merge' });
  }
  async exportar(r: Relatorio) {
    this.exportando.set(true);
    this.aviso.set('');
    this.falha.set('');
    try {
      const cabecalhos = await baixar(
        this.http,
        `${api}/relatorios/${r.tipo}/csv`,
        `relatorio-${r.tipo}-${r.referencia}.csv`,
        r.filtros,
      );
      const linhas = Number(cabecalhos.get('X-Total-Linhas'));
      this.aviso.set(
        `Arquivo gerado com ${formatarInteiro(linhas)} ${linhas === 1 ? 'linha' : 'linhas'}. ` +
          'Na planilha, importe como texto para manter os zeros do brinco.',
      );
    } catch (e) {
      this.falha.set(mensagem(e));
    } finally {
      this.exportando.set(false);
    }
  }
}
