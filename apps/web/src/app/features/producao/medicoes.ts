import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import {
  formatarDia,
  formatarInstante,
  formatarLitros,
  hoje,
  lerLitros,
  somarDias,
  type Correcao,
} from '../../shared/medidas';
interface Medicao {
  id: string;
  data: string;
  litros: string;
  origem: string;
  autor: string;
  versao: number;
  correcoes: Correcao<{ data: string; litros: string }>[];
}
interface Consulta {
  de: string;
  ate: string;
  totalLitros: string;
  mediaLitros: string | null;
  diasMedidos: number;
  itens: Medicao[];
}
/** Lançamentos diários de leite. Serve ao animal e ao tanque, cada um com suas rotas. */
@Component({
  selector: 'app-medicoes',
  imports: [ReactiveFormsModule],
  templateUrl: './medicoes.html',
})
export class Medicoes {
  private readonly http = inject(HttpClient);
  readonly rota = input.required<string>();
  readonly rotaCorrecao = input.required<string>();
  /** Texto conferido pela pessoa antes de gravar. */
  readonly identificacao = input.required<string>();
  readonly inteiros = input(3);
  readonly podeLancar = input(false);
  readonly podeCorrigir = input(false);
  readonly dia = formatarDia;
  readonly litros = formatarLitros;
  readonly quando = formatarInstante;
  readonly mensagem = mensagem;
  readonly hoje = hoje;
  readonly intervalo = signal({ de: somarDias(hoje(), -29), ate: hoje() });
  readonly consulta = resource({
    params: () => ({ rota: this.rota(), ...this.intervalo() }),
    loader: ({ params: { rota, ...params } }) =>
      firstValueFrom(this.http.get<Consulta>(api + rota, { params })),
  });
  /** Todos os dias do intervalo, do mais recente ao mais antigo, com as lacunas. */
  readonly dias = computed(() => {
    if (!this.consulta.hasValue()) return [];
    const { de, ate, itens } = this.consulta.value();
    const porDia = new Map(itens.map((i) => [i.data, i]));
    const dias: { data: string; medicao?: Medicao }[] = [];
    for (let data = ate; data >= de; data = somarDias(data, -1))
      dias.push({ data, medicao: porDia.get(data) });
    return dias;
  });
  readonly form = inject(FormBuilder).nonNullable.group({
    data: [hoje()],
    litros: [''],
    origem: [''],
    motivo: [''],
  });
  readonly corrigindo = signal<Medicao | null>(null);
  readonly conferencia = signal<{ data: string; litros: string } | null>(null);
  readonly erro = signal('');
  readonly conflito = signal(false);
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  filtrar(de: string, ate: string) {
    this.erro.set('');
    if (de && ate) this.intervalo.set({ de, ate });
  }
  private readonly campoLitros = viewChild<ElementRef<HTMLInputElement>>('campoLitros');
  // O formulário fica acima da lista. O foco leva a pessoa até ele.
  private focar() {
    setTimeout(() => this.campoLitros()?.nativeElement.focus());
  }
  private limpar() {
    this.erro.set('');
    this.aviso.set('');
    this.conflito.set(false);
    this.conferencia.set(null);
  }
  preparar(data: string) {
    this.limpar();
    this.corrigindo.set(null);
    this.form.patchValue({ data, litros: '' });
    this.focar();
  }
  corrigir(m: Medicao) {
    this.limpar();
    this.corrigindo.set(m);
    this.form.patchValue({ data: m.data, litros: m.litros.replace('.', ','), motivo: '' });
    this.focar();
  }
  cancelar() {
    this.limpar();
    this.corrigindo.set(null);
    this.form.patchValue({ data: hoje(), litros: '', motivo: '' });
  }
  /** Primeiro passo do lançamento: mostra o que será gravado. */
  conferir() {
    this.limpar();
    const v = this.form.getRawValue(),
      litros = lerLitros(v.litros, this.inteiros());
    if (!v.data || v.data > hoje()) this.erro.set('Informe uma data que não esteja no futuro.');
    else if (litros === null)
      this.erro.set('Informe os litros com até duas casas decimais, por exemplo 25,50.');
    else if (this.corrigindo() ? !v.motivo.trim() : !v.origem.trim())
      this.erro.set(this.corrigindo() ? 'Informe o motivo.' : 'Informe a origem da medição.');
    else if (this.corrigindo()) void this.salvar({ data: v.data, litros });
    else this.conferencia.set({ data: v.data, litros });
  }
  async salvar(medida: { data: string; litros: string }) {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.erro.set('');
    const m = this.corrigindo(),
      v = this.form.getRawValue();
    try {
      await firstValueFrom(
        m
          ? this.http.patch(`${api}${this.rotaCorrecao()}/${m.id}`, {
              ...medida,
              versao: m.versao,
              motivo: v.motivo.trim(),
            })
          : this.http.post(api + this.rota(), { ...medida, origem: v.origem.trim() }),
      );
      this.cancelar();
      this.aviso.set(
        `${m ? 'Correção gravada' : 'Lançamento gravado'}: ${this.litros(medida.litros)} em ${this.dia(medida.data)}.`,
      );
      // Amplia o período para o dia gravado aparecer.
      const { de, ate } = this.intervalo();
      if (medida.data < de) this.intervalo.set({ de: medida.data, ate });
      else if (medida.data > ate) this.intervalo.set({ de, ate: medida.data });
      else this.consulta.reload();
    } catch (e) {
      this.conferencia.set(null);
      this.erro.set(mensagem(e));
      this.conflito.set(e instanceof HttpErrorResponse && e.error?.codigo === 'VERSAO_DESATUALIZADA');
    } finally {
      this.ocupado.set(false);
    }
  }
  /** Traz a versão atual e mantém o que foi digitado. */
  async recarregar() {
    const m = this.corrigindo();
    if (!m) return;
    try {
      const params = this.intervalo();
      const nova = await firstValueFrom(this.http.get<Consulta>(api + this.rota(), { params }));
      this.consulta.set(nova);
      const atual = nova.itens.find((i) => i.id === m.id);
      if (!atual) {
        this.cancelar();
        this.erro.set('O lançamento mudou de data e saiu deste período.');
        return;
      }
      this.limpar();
      this.corrigindo.set(atual);
      this.aviso.set(
        `Seus dados foram mantidos. Registro atual: ${this.litros(atual.litros)} em ${this.dia(atual.data)}.`,
      );
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
}
