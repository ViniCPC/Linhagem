import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem, perfisNomes, Sessao } from '../../core/sessao';
import { Icon } from '../../shared/icon';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { formatarDia, formatarInstante, hoje } from '../../shared/medidas';
import { Lactacoes } from '../producao/lactacoes';
import { Medicoes } from '../producao/medicoes';
import { Documentos } from '../documentos/documentos';
import { Reproducao } from '../reproducao/reproducao';
import { Ocorrencias } from '../sanidade/ocorrencias';
import { rotulo, type Animal, type Lista } from './animal';
import { Filiacao } from './filiacao';
import { descreverFato, type Evento } from './historico';
type Aba = 'ficha' | 'producao' | 'reproducao' | 'saude';
type Modo = 'ficha' | 'criar' | 'editar' | 'arquivar' | 'reativar';
const campos = ['brinco', 'nome', 'sexo', 'raca', 'nascimento'] as const;
type Campo = (typeof campos)[number];
const valores = (a: Animal | null) => ({
  brinco: a?.brinco ?? '',
  nome: a?.nome ?? '',
  sexo: a?.sexo ?? '',
  raca: a?.raca ?? '',
  nascimento: a?.nascimento ?? '',
});
const resultados: Record<Modo, string> = {
  ficha: '',
  criar: 'Animal cadastrado.',
  editar: 'Ficha atualizada.',
  arquivar: 'Ficha arquivada. O histórico foi mantido.',
  reativar: 'Ficha reativada.',
};
const titulos: Record<Modo, string> = {
  ficha: '',
  criar: 'Cadastrar animal',
  editar: 'Corrigir ficha',
  arquivar: 'Arquivar ficha',
  reativar: 'Reativar ficha',
};
@Component({
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Icon,
    DatePipe,
    Documentos,
    Filiacao,
    Lactacoes,
    Medicoes,
    Ocorrencias,
    Reproducao,
  ],
  templateUrl: './rebanho.html',
})
export class Rebanho {
  readonly sessao = inject(Sessao);
  readonly perfisNomes = perfisNomes;
  readonly mensagem = mensagem;
  private readonly http = inject(HttpClient);
  readonly pagina = signal(1);
  readonly busca = signal('');
  readonly situacao = signal('ativos');
  readonly sexo = signal('');
  readonly lactacao = signal('');
  readonly abas = [
    { id: 'ficha', titulo: 'Ficha' },
    { id: 'producao', titulo: 'Produção' },
    { id: 'reproducao', titulo: 'Reprodução' },
    { id: 'saude', titulo: 'Saúde' },
  ] as const;
  readonly aba = signal<Aba>('ficha');
  readonly resumoLactacao = resource({
    loader: () =>
      firstValueFrom(
        this.http.get<{ documentadas: number; semSexo: number; pendentes: number }>(
          api + '/lactacoes/resumo',
        ),
      ),
  });
  readonly lista = resource({
    params: () => ({
      pagina: this.pagina(),
      busca: this.busca(),
      situacao: this.situacao(),
      ...(this.sexo() ? { sexo: this.sexo() } : {}),
      ...(this.lactacao() ? { lactacao: this.lactacao() } : {}),
    }),
    loader: ({ params }) => firstValueFrom(this.http.get<Lista<Animal>>(api + '/animais', { params })),
  });
  readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  readonly selecionado = signal<Animal | null>(null);
  readonly paginaEventos = signal(1);
  readonly eventos = resource({
    params: () =>
      this.selecionado()
        ? {
            id: this.selecionado()!.id,
            pagina: this.paginaEventos(),
            versao: this.selecionado()!.versao,
          }
        : undefined,
    loader: ({ params }) =>
      firstValueFrom(
        this.http.get<Lista<Evento>>(`${api}/animais/${params.id}/historico`, {
          params: { pagina: params.pagina, limite: 10 },
        }),
      ),
  });
  readonly modo = signal<Modo>('ficha');
  readonly titulos = titulos;
  readonly falha = signal('');
  readonly conflito = signal(false);
  readonly recarregada = signal(false);
  readonly salvando = signal(false);
  readonly resultado = signal('');
  readonly form = inject(FormBuilder).nonNullable.group({
    brinco: ['', [Validators.required, Validators.maxLength(40)]],
    nome: ['', Validators.maxLength(120)],
    sexo: [''],
    raca: [''],
    nascimento: [''],
    motivo: ['', Validators.maxLength(300)],
  });
  readonly hoje = hoje;
  readonly instante = formatarInstante;
  readonly rotulo = rotulo;
  readonly dia = formatarDia;
  readonly fato = descreverFato;
  nomeSexo(sexo: string | null | undefined) {
    return sexo === 'F' ? 'Fêmea' : sexo === 'M' ? 'Macho' : 'Não informado';
  }
  nomeRaca(raca: string | null | undefined) {
    return raca === 'HOLANDESA' ? 'Holandesa' : raca || 'Não informada';
  }
  nomeSituacao(a: Animal) {
    if (a.origem === 'EXTERNO') return 'Externo, fora da contagem do rebanho';
    return a.arquivado ? 'Arquivado' : 'Ativo';
  }
  descrever(a: Animal) {
    return [
      a.brinco || 'Sem brinco',
      a.nome || 'Nome não informado',
      a.sexo ? this.nomeSexo(a.sexo) : 'Sexo não informado',
      a.raca ? this.nomeRaca(a.raca) : 'Raça não informada',
      a.nascimento ? formatarDia(a.nascimento) : 'Nascimento não informado',
      this.nomeSituacao(a),
    ].join(' · ');
  }
  nomeAcao(acao: string) {
    return (
      {
        CADASTRO: 'Cadastro',
        ARQUIVAMENTO: 'Arquivamento',
        REATIVACAO: 'Reativação',
        FILIACAO: 'Filiação',
        NASCIMENTO: 'Dados gravados pelo parto',
        NASCIMENTO_DESFEITO: 'Parto cancelado',
      }[acao] || 'Correção'
    );
  }
  mudarAba(aba: Aba) {
    this.aba.set(aba);
    // O histórico reúne os registros feitos nas outras abas.
    if (aba === 'ficha') this.eventos.reload();
  }
  procurar(texto: string) {
    this.pagina.set(1);
    this.busca.set(texto.trim());
  }
  filtrar(situacao: string, sexo: string, lactacao: string) {
    this.pagina.set(1);
    this.situacao.set(situacao);
    this.sexo.set(sexo);
    this.lactacao.set(lactacao);
  }
  abrir(a: Animal | null) {
    this.resultado.set('');
    this.selecionado.set(a);
    this.aba.set('ficha');
    this.paginaEventos.set(1);
    this.iniciar(a ? 'ficha' : 'criar');
    if (!this.modal().nativeElement.open) this.modal().nativeElement.showModal();
    this.modal().nativeElement.scrollTop = 0;
  }
  private readonly rota = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly erroFicha = signal('');
  constructor() {
    const destruir = inject(DestroyRef);
    // Os links de parentesco e do recibo abrem a ficha pelo endereço.
    afterNextRender(() =>
      this.rota.queryParamMap
        .pipe(takeUntilDestroyed(destruir))
        .subscribe((q) => void this.abrirEndereco(q.get('ficha'))),
    );
  }
  private async abrirEndereco(id: string | null) {
    this.erroFicha.set('');
    if (!id) {
      this.modal().nativeElement.close();
      return;
    }
    try {
      const a = await firstValueFrom(this.http.get<Animal>(api + '/animais/' + encodeURIComponent(id)));
      const parametros = this.rota.snapshot.queryParamMap;
      if (parametros.get('ficha') !== id) return;
      this.abrir(a);
      const aba = this.abas.find((b) => b.id === parametros.get('aba'));
      if (aba && a.origem !== 'EXTERNO') this.aba.set(aba.id);
    } catch (e) {
      this.erroFicha.set(mensagem(e));
    }
  }
  aoFechar() {
    // Os lançamentos da ficha podem mudar a lista e as contagens.
    this.resumoLactacao.reload();
    if (this.lactacao()) this.lista.reload();
    this.selecionado.set(null);
    if (this.rota.snapshot.queryParamMap.has('ficha'))
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }
  receberFiliacao({ animal, gravada }: { animal: Animal; gravada: boolean }) {
    this.selecionado.set(animal);
    this.paginaEventos.set(1);
    this.resultado.set(gravada ? 'Filiação atualizada.' : '');
    this.lista.reload();
  }
  fechar() {
    this.modal().nativeElement.close();
  }
  iniciar(modo: Modo) {
    const a = this.selecionado();
    this.falha.set('');
    this.conflito.set(false);
    this.recarregada.set(false);
    this.modo.set(modo);
    this.form.reset({
      ...valores(a),
      // A reativação pede que a pessoa digite o brinco conferido no animal.
      ...(modo === 'reativar' ? { brinco: '' } : {}),
      ...(modo === 'criar' ? { raca: 'HOLANDESA' } : {}),
    });
  }
  /** Busca a versão atual e mantém o que a pessoa digitou. */
  async recarregar() {
    const base = this.selecionado();
    if (!base || this.salvando()) return;
    this.salvando.set(true);
    try {
      const atual = await firstValueFrom(this.http.get<Animal>(api + '/animais/' + base.id));
      if (this.modo() === 'editar') {
        const antes = valores(base),
          agora = valores(atual),
          rascunho = this.form.getRawValue();
        // Campos que a pessoa não tocou acompanham o registro atual.
        for (const campo of campos)
          if (rascunho[campo] === antes[campo]) this.form.controls[campo].setValue(agora[campo]);
      } else if ((this.modo() === 'arquivar') === atual.arquivado) this.modo.set('ficha');
      this.selecionado.set(atual);
      this.falha.set('');
      this.conflito.set(false);
      this.recarregada.set(true);
    } catch (e) {
      this.falha.set(mensagem(e));
    } finally {
      this.salvando.set(false);
    }
  }
  private gravacao() {
    const v = this.form.getRawValue(),
      a = this.selecionado(),
      motivo = v.motivo.trim(),
      dados = {
        // Só o animal externo pode ficar sem brinco.
        brinco: v.brinco.trim() || null,
        nome: v.nome.trim() || null,
        sexo: v.sexo || null,
        raca: v.raca || null,
        nascimento: v.nascimento || null,
      };
    if (!a) return this.http.post<Animal>(api + '/animais', dados);
    const rota = api + '/animais/' + a.id,
      base = { versao: a.versao, motivo };
    if (this.modo() === 'arquivar') return this.http.post<Animal>(rota + '/arquivar', base);
    if (this.modo() === 'reativar')
      return this.http.post<Animal>(rota + '/reativar', { ...base, brinco: dados.brinco });
    const alterados = Object.fromEntries(
      Object.entries(dados).filter(([campo, valor]) => valor !== a[campo as Campo]),
    );
    return Object.keys(alterados).length
      ? this.http.patch<Animal>(rota, { ...alterados, ...base })
      : null;
  }
  async salvar() {
    if (this.salvando()) return;
    this.falha.set('');
    this.conflito.set(false);
    const v = this.form.getRawValue(),
      modo = this.modo();
    const externo = this.selecionado()?.origem === 'EXTERNO';
    if (modo !== 'arquivar' && !v.brinco.trim() && !externo) {
      this.falha.set('Informe o brinco.');
      return;
    }
    if (externo && !v.nome.trim()) {
      this.falha.set('Informe o nome do animal externo.');
      return;
    }
    if (v.nascimento > this.hoje()) {
      this.falha.set('O nascimento não pode estar no futuro.');
      return;
    }
    if (modo !== 'criar' && !v.motivo.trim()) {
      this.falha.set('Informe o motivo.');
      return;
    }
    const pedido = this.gravacao();
    if (!pedido) {
      this.falha.set('Nenhum campo foi alterado.');
      return;
    }
    this.salvando.set(true);
    try {
      this.selecionado.set(await firstValueFrom(pedido));
      this.paginaEventos.set(1);
      this.recarregada.set(false);
      this.modo.set('ficha');
      this.resultado.set(resultados[modo]);
    } catch (e) {
      this.falha.set(mensagem(e));
      this.conflito.set(
        e instanceof HttpErrorResponse &&
          ['VERSAO_DESATUALIZADA', 'JA_ARQUIVADO', 'JA_ATIVO'].includes(e.error?.codigo),
      );
    } finally {
      this.salvando.set(false);
      this.lista.reload();
    }
  }
}
