import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, resource, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { api, mensagem, Sessao } from '../../core/sessao';
import { Icon } from '../../shared/icon';
import { Intencao } from '../../shared/intencao';
import { formatarDoses, formatarInstante, lerDoses } from '../../shared/medidas';
import { rotulo, type Lista } from '../rebanho/animal';
import { LoteForm } from './lote-form';
import {
  descreverCusto,
  nomesTipos,
  type LoteDetalhado,
  type Movimento,
  type TipoAvulso,
} from './tipos';
type Operacao = 'lancar' | 'estornar' | 'conciliar';
@Component({
  imports: [ReactiveFormsModule, RouterLink, Icon, LoteForm],
  templateUrl: './lote.html',
})
export class PaginaLote {
  private readonly http = inject(HttpClient);
  private readonly sessao = inject(Sessao);
  readonly mensagem = mensagem;
  readonly rotulo = rotulo;
  readonly doses = formatarDoses;
  readonly quando = formatarInstante;
  readonly custo = descreverCusto;
  readonly nomes = nomesTipos;
  readonly admin = computed(() => this.sessao.usuario()?.perfil === 'ADMIN');
  readonly podeLancar = computed(() => this.sessao.usuario()?.perfil !== 'CONSULTA');
  readonly tipos = computed(() =>
    (Object.keys(nomesTipos) as TipoAvulso[]).filter((t) => this.admin() || !t.startsWith('AJUSTE')),
  );
  readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id')!)), {
    requireSync: true,
  });
  readonly lote = resource({
    params: () => this.id(),
    loader: ({ params }) => this.buscarLote(params),
  });
  readonly pagina = signal(1);
  readonly extrato = resource({
    params: () => ({ id: this.id(), pagina: this.pagina() }),
    loader: ({ params }) => this.buscarExtrato(params.id, params.pagina),
  });
  readonly editando = signal(false);
  readonly estornando = signal<Movimento | null>(null);
  readonly aviso = signal('');
  readonly falha = signal<{ operacao: Operacao; texto: string } | null>(null);
  readonly ocupado = signal(false);
  private readonly intencoes: Record<Operacao, Intencao> = {
    lancar: new Intencao(),
    estornar: new Intencao(),
    conciliar: new Intencao(),
  };
  private readonly construtor = inject(FormBuilder).nonNullable;
  readonly form = this.construtor.group({
    tipo: ['ENTRADA' as TipoAvulso],
    quantidade: [''],
    motivo: [''],
  });
  readonly formEstorno = this.construtor.group({ motivo: [''] });
  readonly formContagem = this.construtor.group({ contagem: [''], motivo: [''] });
  private readonly digitado = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  /** Saldo previsto com o que está digitado. O servidor confere de novo ao gravar. */
  readonly previsto = computed(() => {
    const { tipo = 'ENTRADA', quantidade = '' } = this.digitado(),
      n = lerDoses(quantidade);
    if (!n || !this.lote.hasValue()) return null;
    return this.lote.value().saldo + (tipo.endsWith('ENTRADA') ? n : -n);
  });
  private readonly campoEstorno = viewChild<ElementRef<HTMLInputElement>>('campoEstorno');
  nome(m: Movimento) {
    return m.tipo === 'ESTORNO'
      ? 'Estorno de ' + nomesTipos[m.tipoOriginal ?? 'ENTRADA'].toLowerCase()
      : nomesTipos[m.tipo];
  }
  private buscarLote(id: string) {
    return firstValueFrom(this.http.get<LoteDetalhado>(`${api}/lotes/${id}`));
  }
  private buscarExtrato(id: string, pagina: number) {
    return firstValueFrom(
      this.http.get<Lista<Movimento>>(`${api}/lotes/${id}/movimentos`, { params: { pagina } }),
    );
  }
  /** Traz saldo e extrato antes de anunciar o resultado, para a tela não mostrar o saldo antigo. */
  private async atualizar() {
    const id = this.id();
    try {
      const [lote, extrato] = await Promise.all([this.buscarLote(id), this.buscarExtrato(id, 1)]);
      this.pagina.set(1);
      this.lote.set(lote);
      this.extrato.set(extrato);
    } catch {
      this.lote.reload();
      this.extrato.reload();
    }
  }
  private recusar(operacao: Operacao, texto: string) {
    this.aviso.set('');
    this.falha.set({ operacao, texto });
    return null;
  }
  private async enviar<T>(operacao: Operacao, rota: string, corpo: object): Promise<T | null> {
    if (this.ocupado()) return null;
    this.ocupado.set(true);
    this.falha.set(null);
    this.aviso.set('');
    const intencao = this.intencoes[operacao];
    try {
      const recibo = await firstValueFrom(
        this.http.post<T>(api + rota, corpo, { headers: intencao.cabecalho([rota, corpo]) }),
      );
      intencao.concluir();
      await this.atualizar();
      return recibo;
    } catch (e) {
      const respondeu = e instanceof HttpErrorResponse && !!e.error?.codigo;
      if (respondeu) await this.atualizar();
      return this.recusar(
        operacao,
        respondeu
          ? mensagem(e)
          : 'A confirmação não chegou. Envie de novo sem mudar os dados. A operação não será gravada duas vezes.',
      );
    } finally {
      this.ocupado.set(false);
    }
  }
  async lancar() {
    const { tipo, quantidade, motivo } = this.form.getRawValue(),
      n = lerDoses(quantidade);
    if (!n) return void this.recusar('lancar', 'Informe a quantidade em doses inteiras.');
    if (!motivo.trim()) return void this.recusar('lancar', 'Informe o motivo.');
    const m = await this.enviar<Movimento>('lancar', `/lotes/${this.id()}/movimentos`, {
      tipo,
      quantidade: n,
      motivo: motivo.trim(),
    });
    if (!m) return;
    this.form.patchValue({ quantidade: '', motivo: '' });
    this.aviso.set(`${nomesTipos[tipo]} de ${formatarDoses(n)}. Saldo após a operação: ${m.saldoApos}.`);
  }
  iniciarEstorno(m: Movimento | null) {
    this.falha.set(null);
    this.formEstorno.reset();
    this.estornando.set(m);
    if (m) setTimeout(() => this.campoEstorno()?.nativeElement.focus());
  }
  async estornar(m: Movimento) {
    const motivo = this.formEstorno.getRawValue().motivo.trim();
    if (!motivo) return void this.recusar('estornar', 'Informe o motivo.');
    const e = await this.enviar<Movimento>('estornar', `/movimentos/${m.id}/estornar`, { motivo });
    if (!e) return;
    this.estornando.set(null);
    this.aviso.set(`Movimento estornado. Saldo após a operação: ${e.saldoApos}.`);
  }
  async conciliar() {
    const { contagem, motivo } = this.formContagem.getRawValue(),
      n = lerDoses(contagem);
    if (n === null) return void this.recusar('conciliar', 'Informe quantas doses foram contadas.');
    if (!motivo.trim()) return void this.recusar('conciliar', 'Informe o motivo.');
    const r = await this.enviar<{ saldo: number }>('conciliar', `/lotes/${this.id()}/conciliar`, {
      contagem: n,
      motivo: motivo.trim(),
    });
    if (!r) return;
    this.formContagem.reset();
    this.aviso.set(`Conferência registrada. Saldo atual: ${r.saldo}.`);
  }
  editar() {
    this.aviso.set('');
    this.editando.set(true);
  }
  async concluirEdicao() {
    await this.atualizar();
    this.editando.set(false);
    this.aviso.set('Dados do lote corrigidos.');
  }
}
