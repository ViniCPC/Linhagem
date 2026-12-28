import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Icon } from '../../shared/icon';
import { mensagem, Sessao } from '../../core/sessao';
@Component({ imports: [ReactiveFormsModule, Icon], templateUrl: './entrada.html' })
export class Entrada {
  readonly sessao = inject(Sessao);
  readonly visivel = signal(false);
  readonly enviando = signal(false);
  readonly erro = signal('');
  private lembrarEmail() {
    try {
      return localStorage.getItem('caderno.email') || '';
    } catch {
      return '';
    }
  }
  private readonly anterior = this.lembrarEmail();
  readonly form = inject(FormBuilder).nonNullable.group({
    email: [this.anterior, [Validators.required, Validators.email, Validators.maxLength(254)]],
    senha: ['', [Validators.required, Validators.maxLength(256)]],
    lembrar: [!!this.anterior],
  });
  async entrar() {
    this.erro.set('');
    this.sessao.aviso.set('');
    if (this.enviando()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.enviando.set(true);
    const { email, senha, lembrar } = this.form.getRawValue();
    try {
      await this.sessao.entrar(email.trim(), senha);
      try {
        if (lembrar) localStorage.setItem('caderno.email', email.trim());
        else localStorage.removeItem('caderno.email');
      } catch {
        /* O acesso também funciona sem armazenamento local. */
      }
      this.form.controls.senha.reset();
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.enviando.set(false);
    }
  }
}
