import { HttpClient } from '@angular/common/http';
import { Component, inject, input, resource, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { formatarDia, formatarInstante, hoje } from '../../shared/medidas';
import { rotulo, type Animal, type Lista } from '../rebanho/animal';
import { InseminacaoForm } from './inseminacao-form';
import { PartoForm } from './parto-form';
import { nomesResultados, type Inseminacao, type Parto, type Resultado } from './tipos';
type Acao = 'inseminacao' | 'parto' | 'resultado' | 'cancelar' | 'cancelarParto';
/** Eventos informados pela equipe. A tela não conclui prenhez nem paternidade. */
@Component({
  selector: 'app-reproducao',
  imports: [ReactiveFormsModule, RouterLink, InseminacaoForm, PartoForm],
  templateUrl: './reproducao.html',
})
export class Reproducao {
  private readonly http = inject(HttpClient);
  readonly animal = input.required<Animal>();
  readonly podeLancar = input(false);
  readonly podeCorrigir = input(false);
  readonly rotulo = rotulo;
  readonly mensagem = mensagem;
  readonly dia = formatarDia;
  readonly quando = formatarInstante;
  readonly hoje = hoje;
  readonly nomes = nomesResultados;
  readonly situacoes = Object.keys(nomesResultados) as Resultado[];
  readonly pagina = signal(1);
  readonly inseminacoes = resource({
    params: () => ({ matrizId: this.animal().id, pagina: this.pagina(), limite: 10 }),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Lista<Inseminacao>>(api + '/inseminacoes', { params })),
  });
  readonly partos = resource({
    params: () => ({ maeId: this.animal().id, limite: 100 }),
    loader: ({ params }) => firstValueFrom(this.http.get<Lista<Parto>>(api + '/partos', { params })),
  });
  /** Formulário aberto e o registro a que ele se refere. */
  readonly aberto = signal<{ acao: Acao; id?: string } | null>(null);
  readonly aviso = signal('');
  readonly erro = signal('');
  readonly ocupado = signal(false);
  private readonly construtor = inject(FormBuilder).nonNullable;
  readonly formResultado = this.construtor.group({
    data: [hoje()],
    resultado: ['' as Resultado | ''],
    retificaId: [''],
    responsavel: [''],
    observacao: [''],
  });
  readonly formCancelarParto = this.construtor.group({ motivo: [''] });
  readonly formCancelar = this.construtor.group({ motivo: [''], dose: ['' as '' | 'USADA' | 'VOLTA'] });
  editando(acao: Acao, id: string) {
    const a = this.aberto();
    return a?.acao === acao && a.id === id;
  }
  abrir(acao: Acao, id?: string) {
    this.aviso.set('');
    this.erro.set('');
    this.formResultado.reset({ data: hoje() });
    this.formCancelar.reset();
    this.formCancelarParto.reset();
    this.aberto.set({ acao, id });
  }
  concluir(aviso: string) {
    this.aberto.set(null);
    this.aviso.set(aviso);
    this.inseminacoes.reload();
    this.partos.reload();
  }
  private async enviar(rota: string, corpo: object, aviso: string) {
    if (this.ocupado()) return;
    this.erro.set('');
    this.ocupado.set(true);
    try {
      await firstValueFrom(this.http.post(api + rota, corpo));
      this.concluir(aviso);
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.ocupado.set(false);
    }
  }
  retificaveis(i: Inseminacao) {
    const corrigidos = new Set(i.resultados.map((r) => r.retificaId));
    return i.resultados.filter((r) => !corrigidos.has(r.id));
  }
  informar(i: Inseminacao) {
    const v = this.formResultado.getRawValue();
    if (!v.data || v.data > hoje()) this.erro.set('Informe uma data que não esteja no futuro.');
    else if (!v.resultado) this.erro.set('Escolha o resultado informado.');
    else if (!v.responsavel.trim()) this.erro.set('Informe o responsável.');
    else if (v.resultado === 'OUTRO' && !v.observacao.trim()) this.erro.set('Descreva o resultado.');
    else
      void this.enviar(
        `/inseminacoes/${i.id}/resultados`,
        {
          ...v,
          retificaId: v.retificaId || undefined,
          responsavel: v.responsavel.trim(),
          observacao: v.observacao.trim() || null,
        },
        'Resultado gravado.',
      );
  }
  cancelar(i: Inseminacao) {
    const { motivo, dose } = this.formCancelar.getRawValue();
    if (i.origem === 'ATUAL' && !dose) this.erro.set('Informe se a dose foi usada.');
    else if (!motivo.trim()) this.erro.set('Informe o motivo.');
    else
      void this.enviar(
        `/inseminacoes/${i.id}/cancelar`,
        {
          motivo: motivo.trim(),
          ...(i.origem === 'ATUAL' ? { doseUsada: dose === 'USADA' } : {}),
        },
        'Inseminação cancelada.' +
          (i.origem === 'HISTORICO'
            ? ''
            : dose === 'USADA'
              ? ' O saldo do lote não mudou.'
              : ' A dose voltou ao lote.'),
      );
  }
  cancelarParto(p: Parto) {
    const motivo = this.formCancelarParto.getRawValue().motivo.trim();
    if (!motivo) this.erro.set('Informe o motivo.');
    else
      void this.enviar(
        `/partos/${p.id}/cancelar`,
        { motivo },
        'Parto cancelado. Os dados que ele gravou nas fichas das crias foram desfeitos.',
      );
  }
}
