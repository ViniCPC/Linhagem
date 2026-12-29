import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { Intencao, respondeu, semResposta } from '../../shared/intencao';
import { formatarDoses, hoje } from '../../shared/medidas';
import { carregarTodos, type Lote, type Touro } from '../estoque/tipos';
import { rotulo, type Animal } from '../rebanho/animal';
@Component({
  selector: 'app-inseminacao-form',
  imports: [ReactiveFormsModule],
  templateUrl: './inseminacao-form.html',
})
export class InseminacaoForm {
  private readonly http = inject(HttpClient);
  readonly matriz = input.required<Animal>();
  readonly gravado = output<string>();
  readonly cancelado = output<void>();
  readonly rotulo = rotulo;
  readonly mensagem = mensagem;
  readonly doses = formatarDoses;
  readonly hoje = hoje;
  readonly historico = signal(false);
  readonly opcoes = resource({
    loader: async () => {
      const [lotes, touros] = await Promise.all([
        carregarTodos<Lote>(this.http, '/lotes?disponivel=true'),
        carregarTodos<Touro>(this.http, '/touros'),
      ]);
      return { lotes, touros };
    },
  });
  readonly form = inject(FormBuilder).nonNullable.group({
    data: [hoje()],
    loteId: [''],
    touroId: [''],
    referencia: [''],
  });
  private readonly digitado = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  readonly lote = computed(() =>
    this.opcoes.hasValue()
      ? this.opcoes.value().lotes.find((l) => l.id === this.digitado().loteId)
      : undefined,
  );
  readonly erro = signal('');
  readonly ocupado = signal(false);
  private readonly intencao = new Intencao();
  alternar(historico: boolean) {
    this.historico.set(historico);
    this.erro.set('');
    this.form.patchValue({ data: historico ? '' : hoje() });
  }
  private conferir({ data, loteId, referencia }: { data: string; loteId: string; referencia: string }) {
    if (data > hoje()) return 'A data não pode estar no futuro.';
    if (this.historico()) return referencia.trim() ? '' : 'Informe a fonte do registro.';
    if (!data) return 'Informe a data da inseminação.';
    return loteId ? '' : 'Escolha o lote da dose.';
  }
  async salvar() {
    if (this.ocupado()) return;
    const v = this.form.getRawValue();
    this.erro.set(this.conferir(v));
    if (this.erro()) return;
    const corpo = this.historico()
      ? {
          matrizId: this.matriz().id,
          origem: 'HISTORICO',
          data: v.data || null,
          touroId: v.touroId || null,
          referencia: v.referencia.trim(),
        }
      : { matrizId: this.matriz().id, origem: 'ATUAL', data: v.data, loteId: v.loteId };
    this.ocupado.set(true);
    try {
      const r = await firstValueFrom(
        this.http.post<{ movimento: { saldoApos: number } | null }>(api + '/inseminacoes', corpo, {
          headers: this.intencao.cabecalho(corpo),
        }),
      );
      this.intencao.concluir();
      this.gravado.emit(
        r.movimento
          ? `Inseminação gravada. Saldo do lote após a baixa: ${r.movimento.saldoApos}.`
          : 'Registro histórico gravado. O estoque não mudou.',
      );
    } catch (e) {
      this.erro.set(respondeu(e) ? mensagem(e) : semResposta);
      if (respondeu(e)) this.opcoes.reload();
    } finally {
      this.ocupado.set(false);
    }
  }
}
