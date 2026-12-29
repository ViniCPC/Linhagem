import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, type OnInit, output, resource, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { lerCentavos } from '../../shared/medidas';
import { rotulo } from '../rebanho/animal';
import {
  carregarTodos,
  descreverCusto,
  type Fornecedor,
  type Lote,
  type LoteDetalhado,
  type SituacaoCusto,
  type Touro,
} from './tipos';
const valores = (l: Lote) => ({
  touroId: l.touro.id,
  fornecedorId: l.fornecedor.id,
  codigo: l.codigo,
  localizacao: l.localizacao,
  ativo: l.ativo,
  custoSituacao: l.custoSituacao,
  custo:
    l.custoSituacao === 'INFORMADO' ? ((l.custoCentavos ?? 0) / 100).toFixed(2).replace('.', ',') : '',
});
type Valores = ReturnType<typeof valores>;
/** Dados do lote. O saldo só muda por movimentos e não aparece aqui. */
@Component({
  selector: 'app-lote-form',
  imports: [ReactiveFormsModule],
  templateUrl: './lote-form.html',
})
export class LoteForm implements OnInit {
  private readonly http = inject(HttpClient);
  /** Lote em correção. Ausente ao criar. */
  readonly lote = input<LoteDetalhado | null>(null);
  readonly touroInicial = input('');
  readonly gravado = output<string>();
  readonly cancelado = output<void>();
  readonly rotulo = rotulo;
  readonly mensagem = mensagem;
  readonly opcoes = resource({
    loader: async () => {
      const [touros, fornecedores] = await Promise.all([
        carregarTodos<Touro>(this.http, '/touros'),
        carregarTodos<Fornecedor>(this.http, '/fornecedores'),
      ]);
      return { touros, fornecedores };
    },
  });
  readonly form = inject(FormBuilder).nonNullable.group({
    touroId: [''],
    fornecedorId: [''],
    codigo: [''],
    localizacao: [''],
    ativo: [true],
    custoSituacao: ['DESCONHECIDO' as SituacaoCusto],
    custo: [''],
    motivo: [''],
  });
  private base: LoteDetalhado | null = null;
  readonly erro = signal('');
  readonly aviso = signal('');
  readonly conflito = signal(false);
  readonly ocupado = signal(false);
  ngOnInit() {
    const l = this.lote();
    if (l) {
      this.form.patchValue(valores(l));
      this.basear(l);
    } else this.form.patchValue({ touroId: this.touroInicial() });
  }
  private basear(l: LoteDetalhado) {
    this.base = l;
    if (l.movimentos)
      for (const campo of ['touroId', 'fornecedorId'] as const) this.form.controls[campo].disable();
  }
  private conferir(v: Valores & { motivo: string }) {
    if (!v.touroId || !v.fornecedorId) return 'Escolha o touro e o fornecedor.';
    if (!v.codigo.trim()) return 'Informe o código do lote.';
    if (!v.localizacao.trim()) return 'Informe onde o lote está guardado.';
    if (v.custoSituacao === 'INFORMADO' && lerCentavos(v.custo) === null)
      return 'Informe o custo com até duas casas decimais, por exemplo 45,90.';
    return this.base && !v.motivo.trim() ? 'Informe o motivo.' : '';
  }
  async salvar() {
    if (this.ocupado()) return;
    const v = this.form.getRawValue(),
      base = this.base;
    this.conflito.set(false);
    this.erro.set(this.conferir(v));
    if (this.erro()) return;
    const dados = {
      touroId: v.touroId,
      fornecedorId: v.fornecedorId,
      codigo: v.codigo.trim(),
      localizacao: v.localizacao.trim(),
      custoSituacao: v.custoSituacao,
      custoCentavos: v.custoSituacao === 'INFORMADO' ? lerCentavos(v.custo) : null,
    };
    this.ocupado.set(true);
    try {
      const { id } = await firstValueFrom(
        base
          ? this.http.patch<{ id: string }>(`${api}/lotes/${base.id}`, {
              ...dados,
              ativo: v.ativo,
              versao: base.versao,
              motivo: v.motivo.trim(),
            })
          : this.http.post<{ id: string }>(api + '/lotes', dados),
      );
      this.gravado.emit(id);
    } catch (e) {
      this.erro.set(mensagem(e));
      this.conflito.set(
        !!base &&
          e instanceof HttpErrorResponse &&
          ['VERSAO_DESATUALIZADA', 'LOTE_COM_MOVIMENTO'].includes(e.error?.codigo),
      );
    } finally {
      this.ocupado.set(false);
    }
  }
  /** Traz a versão atual e mantém os campos que a pessoa mudou. */
  async recarregar() {
    const base = this.base;
    if (!base || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const atual = await firstValueFrom(this.http.get<LoteDetalhado>(`${api}/lotes/${base.id}`));
      const antes = valores(base),
        agora = valores(atual),
        rascunho = this.form.getRawValue(),
        travados = atual.movimentos ? ['touroId', 'fornecedorId'] : [];
      const mudou = (campo: keyof Valores) =>
        rascunho[campo] !== antes[campo] && !travados.includes(campo);
      // Situação e valor do custo são uma única informação.
      const custo = mudou('custoSituacao') || mudou('custo');
      for (const campo of Object.keys(agora) as (keyof Valores)[])
        if (campo.startsWith('custo') ? !custo : !mudou(campo))
          this.form.patchValue({ [campo]: agora[campo] });
      this.basear(atual);
      this.erro.set('');
      this.conflito.set(false);
      this.aviso.set(
        `Lote recarregado. O que você digitou foi mantido. Registro atual: ${atual.codigo} · ${atual.localizacao} · custo ${descreverCusto(atual).toLowerCase()}.`,
      );
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
