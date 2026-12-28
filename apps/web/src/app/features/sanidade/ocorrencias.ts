import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, resource, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { formatarDia, formatarInstante, hoje, type Correcao } from '../../shared/medidas';
import type { Lista } from '../rebanho/animal';
interface Texto {
  data: string;
  tipo: 'OBSERVACAO' | 'DIAGNOSTICO';
  descricao: string;
  categoria: string | null;
  responsavel: string;
}
interface Ocorrencia extends Texto {
  id: string;
  autor: string;
  versao: number;
  correcoes: Correcao<Texto>[];
}
@Component({
  selector: 'app-ocorrencias',
  imports: [ReactiveFormsModule],
  templateUrl: './ocorrencias.html',
})
export class Ocorrencias {
  private readonly http = inject(HttpClient);
  readonly animalId = input.required<string>();
  readonly podeLancar = input(false);
  readonly podeCorrigir = input(false);
  readonly dia = formatarDia;
  readonly quando = formatarInstante;
  readonly mensagem = mensagem;
  readonly hoje = hoje;
  readonly tipos = {
    OBSERVACAO: 'Observação',
    DIAGNOSTICO: 'Diagnóstico registrado por profissional',
  } as const;
  readonly pagina = signal(1);
  readonly consulta = resource({
    params: () => ({ id: this.animalId(), pagina: this.pagina() }),
    loader: ({ params }) =>
      firstValueFrom(
        this.http.get<Lista<Ocorrencia>>(`${api}/animais/${params.id}/ocorrencias`, {
          params: { pagina: params.pagina, limite: 10 },
        }),
      ),
  });
  readonly editando = signal(false);
  readonly alvo = signal<Ocorrencia | null>(null);
  readonly erro = signal('');
  readonly conflito = signal(false);
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    data: [hoje()],
    tipo: ['OBSERVACAO' as Texto['tipo']],
    descricao: [''],
    categoria: [''],
    responsavel: [''],
    motivo: [''],
  });
  iniciar(alvo: Ocorrencia | null) {
    this.fechar();
    this.alvo.set(alvo);
    this.form.reset(
      alvo
        ? {
            data: alvo.data,
            tipo: alvo.tipo,
            descricao: alvo.descricao,
            categoria: alvo.categoria ?? '',
            responsavel: alvo.responsavel,
          }
        : { data: hoje() },
    );
    this.editando.set(true);
  }
  fechar() {
    this.editando.set(false);
    this.erro.set('');
    this.aviso.set('');
    this.conflito.set(false);
  }
  async salvar() {
    if (this.ocupado()) return;
    this.erro.set('');
    this.conflito.set(false);
    const { motivo, ...v } = this.form.getRawValue(),
      alvo = this.alvo();
    if (!v.data || v.data > hoje()) this.erro.set('Informe uma data que não esteja no futuro.');
    else if (!v.descricao.trim()) this.erro.set('Descreva a ocorrência.');
    else if (!v.responsavel.trim()) this.erro.set('Informe o responsável.');
    else if (alvo && !motivo.trim()) this.erro.set('Informe o motivo.');
    if (this.erro()) return;
    const dados = { ...v, categoria: v.categoria.trim() || null };
    this.ocupado.set(true);
    try {
      await firstValueFrom(
        alvo
          ? this.http.patch(`${api}/ocorrencias/${alvo.id}`, { ...dados, versao: alvo.versao, motivo })
          : this.http.post(`${api}/animais/${this.animalId()}/ocorrencias`, dados),
      );
      this.fechar();
      this.aviso.set(alvo ? 'Correção gravada.' : 'Ocorrência gravada.');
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
        this.http.get<Lista<Ocorrencia>>(`${api}/animais/${this.animalId()}/ocorrencias`, {
          params: { pagina: this.pagina(), limite: 10 },
        }),
      );
      this.consulta.set(nova);
      const atual = nova.itens.find((i) => i.id === this.alvo()?.id);
      this.erro.set('');
      this.conflito.set(false);
      if (!atual) {
        this.fechar();
        this.aviso.set('A ocorrência mudou de data. Procure o registro na lista.');
        return;
      }
      this.alvo.set(atual);
      this.aviso.set(
        `Seus dados foram mantidos. Registro atual, de ${this.dia(atual.data)}: ${atual.descricao}`,
      );
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
}
