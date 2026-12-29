import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, resource, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { formatarDia, formatarInstante, hoje, somarDias, type Correcao } from '../../shared/medidas';
interface Periodo {
  id: string;
  inicio: string;
  fim: string | null;
  versao: number;
  correcoes: Correcao<{ inicio: string; fim: string | null }>[];
}
interface Consulta {
  itens: Periodo[];
  pendente: { informadaEm: string; fonte: string } | null;
}
type Modo = 'abrir' | 'pendente' | 'fechar' | 'corrigir' | 'descartar';
@Component({
  selector: 'app-lactacoes',
  imports: [ReactiveFormsModule],
  templateUrl: './lactacoes.html',
})
export class Lactacoes {
  private readonly http = inject(HttpClient);
  readonly animalId = input.required<string>();
  readonly podeLancar = input(false);
  readonly podeCorrigir = input(false);
  readonly dia = formatarDia;
  readonly quando = formatarInstante;
  readonly mensagem = mensagem;
  readonly hoje = hoje;
  readonly amanha = () => somarDias(hoje(), 1);
  readonly titulos: Record<Modo, string> = {
    abrir: 'Informar período',
    pendente: 'Marcar para revisão',
    fechar: 'Fechar período',
    corrigir: 'Corrigir período',
    descartar: 'Descartar pendência',
  };
  readonly consulta = resource({
    params: () => this.animalId(),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Consulta>(`${api}/animais/${params}/lactacoes`)),
  });
  readonly modo = signal<Modo | null>(null);
  readonly alvo = signal<Periodo | null>(null);
  readonly erro = signal('');
  readonly conflito = signal(false);
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    inicio: [''],
    fim: [''],
    fonte: [''],
    motivo: [''],
  });
  descrever(p: { inicio: string; fim: string | null }) {
    return `Início ${this.dia(p.inicio)} · ` + (p.fim ? `Fim ${this.dia(p.fim)}` : 'Em aberto');
  }
  /** O fim já está fora do período. Quem termina amanhã ainda está em lactação hoje. */
  incluiHoje(c: Consulta) {
    const dia = hoje();
    return c.itens.some((p) => p.inicio <= dia && (!p.fim || p.fim > dia));
  }
  iniciar(modo: Modo | null, alvo: Periodo | null = null) {
    this.erro.set('');
    this.aviso.set('');
    this.conflito.set(false);
    this.modo.set(modo);
    this.alvo.set(alvo);
    this.form.reset({ inicio: alvo?.inicio ?? '', fim: alvo?.fim ?? '' });
  }
  async salvar() {
    const modo = this.modo(),
      alvo = this.alvo();
    if (!modo || this.ocupado()) return;
    this.erro.set('');
    this.conflito.set(false);
    const v = this.form.getRawValue(),
      motivo = v.motivo.trim(),
      fonte = v.fonte.trim(),
      base = `${api}/animais/${this.animalId()}`;
    if ((modo === 'abrir' || modo === 'corrigir') && !v.inicio) {
      this.erro.set('Informe o início. Se ele não é conhecido, marque a ficha para revisão.');
      return;
    }
    if (modo === 'fechar' && !v.fim) {
      this.erro.set('Informe o primeiro dia fora da lactação.');
      return;
    }
    if (modo === 'pendente' ? !fonte : modo !== 'abrir' && !motivo) {
      this.erro.set(modo === 'pendente' ? 'Informe a fonte.' : 'Informe o motivo.');
      return;
    }
    const pedidos = {
      abrir: () => this.http.post(base + '/lactacoes', { inicio: v.inicio, fim: v.fim || null }),
      pendente: () => this.http.post(base + '/lactacao-pendente', { data: hoje(), fonte }),
      descartar: () => this.http.post(base + '/lactacao-pendente/descartar', { motivo }),
      fechar: () =>
        this.http.patch(`${api}/lactacoes/${alvo!.id}`, { fim: v.fim, versao: alvo!.versao, motivo }),
      corrigir: () =>
        this.http.patch(`${api}/lactacoes/${alvo!.id}`, {
          inicio: v.inicio,
          fim: v.fim || null,
          versao: alvo!.versao,
          motivo,
        }),
    };
    this.ocupado.set(true);
    try {
      await firstValueFrom(pedidos[modo]());
      this.iniciar(null);
      this.aviso.set('Lactação atualizada.');
      this.consulta.reload();
    } catch (e) {
      this.erro.set(mensagem(e));
      this.conflito.set(e instanceof HttpErrorResponse && e.error?.codigo === 'VERSAO_DESATUALIZADA');
    } finally {
      this.ocupado.set(false);
    }
  }
  /** Traz a versão atual e mantém o que foi digitado. */
  async recarregar() {
    try {
      const nova = await firstValueFrom(
        this.http.get<Consulta>(`${api}/animais/${this.animalId()}/lactacoes`),
      );
      this.consulta.set(nova);
      const atual = nova.itens.find((i) => i.id === this.alvo()?.id);
      if (!atual || (this.modo() === 'fechar' && atual.fim)) {
        this.iniciar(null);
        this.aviso.set('O período já foi alterado. Confira os dados atuais.');
        return;
      }
      this.alvo.set(atual);
      this.erro.set('');
      this.conflito.set(false);
      this.aviso.set('Seus dados foram mantidos. Registro atual: ' + this.descrever(atual) + '.');
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
}
