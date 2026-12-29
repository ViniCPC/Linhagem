import { HttpClient } from '@angular/common/http';
import { Component, inject, resource } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem, type Usuario } from '../../core/sessao';
import { formatarInstante, formatarInteiro, hoje } from '../../shared/medidas';
import { carregarTodos } from '../estoque/tipos';
import type { Lista } from '../rebanho/animal';
import { lerFiltros } from '../relatorios/tipos';
type Campos = Record<string, unknown>;
interface Registro {
  id: string;
  instante: string;
  autor: string | null;
  entidade: string;
  entidadeId: string;
  acao: string;
  motivo: string;
  detalhes: { antes?: Campos; depois?: Campos } | null;
}
const entidades: Record<string, string> = {
  animais: 'Ficha de animal',
  lactacoes: 'Período de lactação',
  lactacoes_pendentes: 'Lactação a confirmar',
  producoes: 'Leite individual',
  coletas_tanque: 'Leite no tanque',
  ocorrencias: 'Ocorrência de saúde',
  fornecedores: 'Fornecedor',
  touros: 'Touro',
  lotes: 'Lote de doses',
  movimentos: 'Movimento de doses',
  inseminacoes: 'Inseminação',
  resultados: 'Resultado de inseminação',
  partos: 'Parto',
  documentos: 'Documento',
  importacoes: 'Importação',
  relatorios: 'Relatório',
  usuarios: 'Conta de acesso',
  copias: 'Cópia de segurança',
};
const acoes: Record<string, string> = {
  CADASTRO: 'Cadastro',
  CORRECAO: 'Correção',
  RETIFICACAO: 'Retificação',
  CANCELAMENTO: 'Cancelamento',
  FILIACAO: 'Filiação',
  ARQUIVAMENTO: 'Arquivamento',
  REATIVACAO: 'Reativação',
  NASCIMENTO: 'Nascimento',
  NASCIMENTO_DESFEITO: 'Nascimento desfeito',
  RESOLUCAO: 'Pendência resolvida',
  ENTRADA: 'Entrada de doses',
  SAIDA: 'Saída de doses',
  AJUSTE_ENTRADA: 'Ajuste para mais',
  AJUSTE_SAIDA: 'Ajuste para menos',
  ESTORNO: 'Estorno',
  CONCILIACAO: 'Conferência de estoque',
  CONFIRMACAO: 'Importação confirmada',
  EXPORTACAO: 'Exportação',
  CRIACAO: 'Criação de acesso',
  ALTERACAO: 'Alteração de acesso',
  LOGIN: 'Entrada no sistema',
  LOGOUT: 'Saída do sistema',
  RESTAURACAO: 'Restauração',
};
const texto = (valor: unknown) =>
  valor === null || valor === undefined
    ? 'vazio'
    : typeof valor === 'object'
      ? JSON.stringify(valor)
      : String(valor);
@Component({ imports: [RouterLink], templateUrl: './auditoria.html' })
export class Auditoria {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly endereco = toSignal(inject(ActivatedRoute).queryParams, { requireSync: true });
  readonly mensagem = mensagem;
  readonly quando = formatarInstante;
  readonly inteiro = formatarInteiro;
  readonly hoje = hoje();
  readonly teto = Math.ceil;
  readonly entidades = Object.entries(entidades);
  readonly acoes = Object.entries(acoes);
  readonly registros = resource({
    params: () => this.endereco(),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Lista<Registro>>(api + '/auditoria', { params })),
  });
  readonly contas = resource({ loader: () => carregarTodos<Usuario>(this.http, '/usuarios') });
  filtro(nome: string): string {
    return this.endereco()[nome] ?? '';
  }
  nomeEntidade(r: Registro) {
    return entidades[r.entidade] ?? r.entidade;
  }
  nomeAcao(r: Registro) {
    return acoes[r.acao] ?? r.acao;
  }
  /** Somente o que mudou entre o registro anterior e o novo. */
  mudancas({ detalhes }: Registro) {
    const { antes, depois } = detalhes ?? {};
    if (!antes || !depois) return [];
    return Object.keys({ ...antes, ...depois })
      .filter((c) => c !== 'versao' && texto(antes[c]) !== texto(depois[c]))
      .map((campo) => ({ campo, antes: texto(antes[campo]), depois: texto(depois[campo]) }));
  }
  filtrar(evento: Event) {
    evento.preventDefault();
    void this.router.navigate([], { queryParams: lerFiltros(evento.target) });
  }
  paginar(pagina: number) {
    void this.router.navigate([], { queryParams: { pagina }, queryParamsHandling: 'merge' });
  }
}
