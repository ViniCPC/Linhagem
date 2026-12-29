import { Component, ElementRef, inject, resource, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api, mensagem, type Perfil, perfisNomes, Sessao, type Usuario } from '../../core/sessao';
import type { Lista } from '../rebanho/animal';
import { Icon } from '../../shared/icon';
interface Conta extends Usuario {
  email: string;
  versao: number;
  ativo: boolean;
}
@Component({ imports: [ReactiveFormsModule, Icon, RouterLink], templateUrl: './usuarios.html' })
export class Usuarios {
  private readonly http = inject(HttpClient);
  private readonly sessao = inject(Sessao);
  readonly perfisNomes = perfisNomes;
  readonly mensagem = mensagem;
  readonly pagina = signal(1);
  readonly lista = resource({
    params: () => this.pagina(),
    loader: ({ params }) =>
      firstValueFrom(this.http.get<Lista<Conta>>(api + '/usuarios', { params: { pagina: params } })),
  });
  readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  readonly conta = signal<Conta | null>(null);
  readonly erro = signal('');
  readonly aviso = signal('');
  readonly salvando = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    nome: [''],
    email: [''],
    senha: [''],
    perfil: ['OPERADOR' as Perfil, Validators.required],
    ativo: [true],
    motivo: [''],
  });
  abrir(conta: Conta | null) {
    this.conta.set(conta);
    this.erro.set('');
    this.aviso.set('');
    this.form.reset({ perfil: conta?.perfil || 'OPERADOR', ativo: conta?.ativo ?? true });
    this.modal().nativeElement.showModal();
  }
  async salvar() {
    if (this.salvando()) return;
    this.erro.set('');
    this.salvando.set(true);
    const c = this.conta(),
      v = this.form.getRawValue();
    try {
      await firstValueFrom(
        c
          ? this.http.patch<Conta>(api + '/usuarios/' + c.id, {
              perfil: v.perfil,
              ativo: v.ativo,
              versao: c.versao,
              motivo: v.motivo,
            })
          : this.http.post<Conta>(api + '/usuarios', {
              nome: v.nome,
              email: v.email,
              senha: v.senha,
              perfil: v.perfil,
            }),
      );
      this.form.controls.senha.reset();
      this.modal().nativeElement.close();
      if (c?.id === this.sessao.usuario()?.id) {
        this.sessao.expirar();
        return;
      }
      this.aviso.set(c ? 'Acesso atualizado.' : 'Conta criada.');
      this.lista.reload();
    } catch (e) {
      this.erro.set(mensagem(e));
      this.lista.reload();
    } finally {
      this.salvando.set(false);
    }
  }
}
