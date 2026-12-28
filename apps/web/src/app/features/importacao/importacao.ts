import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, resource, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
type Coluna = 'brinco' | 'nome' | 'sexo' | 'nascimento' | 'raca';
interface Linha {
  linha: number;
  valores: Record<Coluna, string>;
  erros: { campo: Coluna | 'linha'; mensagem: string }[];
  animalId?: string;
}
interface Previa {
  id: string;
  arquivo: string;
  situacao: 'PREVIA' | 'EXPIRADA' | 'CONFIRMADA';
  expiraEm: string;
  confirmadaEm: string | null;
  total: number;
  validas: number;
  comErro: number;
  linhas: Linha[];
}
@Component({ imports: [RouterLink, DatePipe], templateUrl: './importacao.html' })
export class Importacao {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? undefined;
  readonly mensagem = mensagem;
  readonly modelo = api + '/importacoes/modelo';
  readonly colunas: { campo: Coluna; titulo: string }[] = [
    { campo: 'brinco', titulo: 'Brinco' },
    { campo: 'nome', titulo: 'Nome' },
    { campo: 'sexo', titulo: 'Sexo' },
    { campo: 'nascimento', titulo: 'Nascimento' },
    { campo: 'raca', titulo: 'Raça' },
  ];
  readonly arquivo = signal<File | null>(null);
  readonly ocupado = signal(false);
  readonly erro = signal('');
  readonly somenteErros = signal(false);
  readonly previa = resource({
    params: () => this.id,
    loader: ({ params }) => firstValueFrom(this.http.get<Previa>(api + '/importacoes/' + params)),
  });
  readonly linhas = computed(() => {
    const linhas = this.previa.hasValue() ? this.previa.value().linhas : [];
    return this.somenteErros() ? linhas.filter((l) => l.erros.length) : linhas;
  });
  erros(l: Linha, campo: Coluna | 'linha') {
    return l.erros.filter((e) => e.campo === campo);
  }
  escolher(campo: HTMLInputElement) {
    this.erro.set('');
    this.arquivo.set(campo.files?.[0] ?? null);
  }
  async enviar(campo: HTMLInputElement) {
    const arquivo = this.arquivo();
    if (this.ocupado()) return;
    if (!arquivo) {
      this.erro.set('Escolha um arquivo CSV.');
      return;
    }
    this.erro.set('');
    this.ocupado.set(true);
    try {
      const { id } = await firstValueFrom(
        this.http.post<Previa>(api + '/importacoes', arquivo, {
          headers: { 'Content-Type': 'text/csv' },
          params: { arquivo: arquivo.name.slice(-120) },
        }),
      );
      await this.router.navigate(['/importacao', id]);
    } catch (e) {
      this.erro.set(mensagem(e));
      // O navegador recusa reler um arquivo salvo depois da escolha.
      campo.value = '';
      this.arquivo.set(null);
    } finally {
      this.ocupado.set(false);
    }
  }
  async confirmar(p: Previa) {
    if (this.ocupado()) return;
    this.erro.set('');
    this.ocupado.set(true);
    try {
      this.previa.set(
        await firstValueFrom(this.http.post<Previa>(`${api}/importacoes/${p.id}/confirmar`, null)),
      );
    } catch (e) {
      this.erro.set(mensagem(e));
      if (e instanceof HttpErrorResponse && e.error?.codigo === 'PREVIA_EXPIRADA') this.previa.reload();
    } finally {
      this.ocupado.set(false);
    }
  }
}
