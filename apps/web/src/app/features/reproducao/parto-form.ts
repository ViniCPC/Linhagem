import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { formatarDia, hoje } from '../../shared/medidas';
import { rotulo, type Animal, type Lista } from '../rebanho/animal';
import type { Inseminacao } from './tipos';
@Component({
  selector: 'app-parto-form',
  imports: [ReactiveFormsModule],
  templateUrl: './parto-form.html',
})
export class PartoForm {
  private readonly http = inject(HttpClient);
  readonly mae = input.required<Animal>();
  readonly gravado = output<string>();
  readonly cancelado = output<void>();
  readonly rotulo = rotulo;
  readonly mensagem = mensagem;
  readonly dia = formatarDia;
  readonly hoje = hoje;
  /** Inseminações válidas e ainda sem parto. */
  readonly inseminacoes = resource({
    params: () => ({ matrizId: this.mae().id, limite: 100 }),
    loader: async ({ params }) => {
      const { itens } = await firstValueFrom(
        this.http.get<Lista<Inseminacao>>(api + '/inseminacoes', { params }),
      );
      return itens.filter((i) => !i.canceladaEm && !i.partoId);
    },
  });
  readonly form = inject(FormBuilder).nonNullable.group({
    data: [hoje()],
    inseminacaoId: [''],
    paiConfirmado: [false],
    observacao: [''],
  });
  private readonly digitado = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  readonly touro = computed(() =>
    this.inseminacoes.hasValue()
      ? (this.inseminacoes.value().find((i) => i.id === this.digitado().inseminacaoId)?.touro ?? null)
      : null,
  );
  readonly crias = signal<Animal[]>([]);
  readonly achados = signal<Lista<Animal> | null>(null);
  readonly erro = signal('');
  readonly ocupado = signal(false);
  async procurar(texto: string) {
    this.erro.set('');
    if (!texto.trim()) return;
    try {
      const r = await firstValueFrom(
        this.http.get<Lista<Animal>>(api + '/animais', {
          params: { busca: texto.trim(), situacao: 'todos', limite: 8 },
        }),
      );
      const usados = [this.mae().id, ...this.crias().map((c) => c.id)];
      this.achados.set({ ...r, itens: r.itens.filter((a) => !usados.includes(a.id)) });
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
  incluir(a: Animal) {
    this.crias.update((c) => [...c, a]);
    this.achados.set(null);
  }
  remover(a: Animal) {
    this.crias.update((c) => c.filter((x) => x !== a));
  }
  async salvar() {
    if (this.ocupado()) return;
    const v = this.form.getRawValue();
    this.erro.set(!v.data || v.data > hoje() ? 'Informe uma data que não esteja no futuro.' : '');
    if (this.erro()) return;
    this.ocupado.set(true);
    try {
      await firstValueFrom(
        this.http.post(api + '/partos', {
          maeId: this.mae().id,
          data: v.data,
          inseminacaoId: v.inseminacaoId || null,
          criaIds: this.crias().map((c) => c.id),
          paiConfirmado: !!this.touro() && !!this.crias().length && v.paiConfirmado,
          observacao: v.observacao.trim() || null,
        }),
      );
      this.gravado.emit('Parto gravado.');
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
