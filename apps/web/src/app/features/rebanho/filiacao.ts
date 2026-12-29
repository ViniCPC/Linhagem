import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { rotulo, type Animal, type Lista } from './animal';
type Papel = 'pai' | 'mae';
type Resumo = Pick<Animal, 'id' | 'brinco' | 'nome' | 'sexo' | 'arquivado' | 'origem'>;
type Ramo = Resumo & { pai: Resumo | null; mae: Resumo | null };
interface Ancestrais {
  fonte: string | null;
  registradaEm: string | null;
  pai: Ramo | null;
  mae: Ramo | null;
}
@Component({
  selector: 'app-filiacao',
  imports: [RouterLink, DatePipe, NgTemplateOutlet],
  templateUrl: './filiacao.html',
})
export class Filiacao {
  private readonly http = inject(HttpClient);
  readonly animal = input.required<Animal>();
  readonly podeEditar = input(false);
  /** Ficha gravada ou recarregada. */
  readonly atualizada = output<{ animal: Animal; gravada: boolean }>();
  readonly rotulo = rotulo;
  readonly mensagem = mensagem;
  readonly papeis: { papel: Papel; titulo: string; avo: string; avoM: string }[] = [
    { papel: 'mae', titulo: 'Mãe', avo: 'Avó materna', avoM: 'Avô materno' },
    { papel: 'pai', titulo: 'Pai', avo: 'Avó paterna', avoM: 'Avô paterno' },
  ];
  private readonly id = computed(() => this.animal().id);
  readonly arvore = resource({
    params: () => ({ id: this.id(), versao: this.animal().versao }),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Ancestrais>(`${api}/animais/${params.id}/ancestrais`)),
  });
  // Trocar de ficha encerra a edição. Uma nova versão da mesma ficha mantém o rascunho.
  readonly editando = linkedSignal({ source: this.id, computation: () => false });
  readonly escolha = signal<Record<Papel, Resumo | null>>({ pai: null, mae: null });
  readonly resultados = signal<{ papel: Papel; itens: Resumo[]; mais: boolean } | null>(null);
  readonly fonte = signal('');
  readonly erro = signal('');
  readonly conflito = signal(false);
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  editar(atual: Ancestrais) {
    this.escolha.set({ pai: atual.pai, mae: atual.mae });
    this.fonte.set(atual.fonte ?? '');
    this.resultados.set(null);
    this.limpar();
    this.editando.set(true);
  }
  private limpar() {
    this.erro.set('');
    this.aviso.set('');
    this.conflito.set(false);
  }
  definir(papel: Papel, animal: Resumo | null) {
    this.escolha.update((e) => ({ ...e, [papel]: animal }));
    this.resultados.set(null);
  }
  async procurar(papel: Papel, texto: string) {
    this.erro.set('');
    if (!texto.trim()) return;
    try {
      const { itens, total } = await firstValueFrom(
        this.http.get<Lista<Animal>>(api + '/animais', {
          params: { busca: texto.trim(), situacao: 'todos', origem: 'TODAS', limite: 100 },
        }),
      );
      const oposto = papel === 'pai' ? 'F' : 'M';
      const compativeis = itens.filter((a) => a.sexo !== oposto && a.id !== this.id());
      this.resultados.set({
        papel,
        itens: compativeis.slice(0, 8),
        mais: compativeis.length > 8 || total > itens.length,
      });
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
  async salvar() {
    if (this.ocupado()) return;
    this.limpar();
    if (!this.fonte().trim()) {
      this.erro.set('Informe a fonte.');
      return;
    }
    this.ocupado.set(true);
    const { pai, mae } = this.escolha();
    try {
      const animal = await firstValueFrom(
        this.http.put<Animal>(`${api}/animais/${this.id()}/filiacao`, {
          paiId: pai?.id ?? null,
          maeId: mae?.id ?? null,
          fonte: this.fonte().trim(),
          versao: this.animal().versao,
        }),
      );
      this.editando.set(false);
      this.atualizada.emit({ animal, gravada: true });
    } catch (e) {
      this.erro.set(mensagem(e));
      this.conflito.set(e instanceof HttpErrorResponse && e.error?.codigo === 'VERSAO_DESATUALIZADA');
    } finally {
      this.ocupado.set(false);
    }
  }
  async recarregar() {
    try {
      const animal = await firstValueFrom(this.http.get<Animal>(api + '/animais/' + this.id()));
      const { pai, mae } = await firstValueFrom(
        this.http.get<Ancestrais>(`${api}/animais/${this.id()}/ancestrais`),
      );
      this.limpar();
      this.aviso.set(
        `Ficha recarregada. Suas escolhas foram mantidas. Registro atual: mãe ${mae ? rotulo(mae) : 'desconhecida'}, pai ${pai ? rotulo(pai) : 'desconhecido'}.`,
      );
      this.atualizada.emit({ animal, gravada: false });
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
}
