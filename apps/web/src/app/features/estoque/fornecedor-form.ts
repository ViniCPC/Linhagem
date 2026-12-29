import { HttpClient } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import type { Fornecedor } from './tipos';
@Component({
  selector: 'app-fornecedor-form',
  imports: [ReactiveFormsModule],
  template: `<form class="stack lancamento" [formGroup]="form" (ngSubmit)="salvar()">
    <h3>Cadastrar fornecedor</h3>
    <label>Nome do fornecedor<input formControlName="nome" maxlength="120" /></label>
    <label
      >CPF ou CNPJ (opcional)<input formControlName="documento" maxlength="20" autocomplete="off"
    /></label>
    <label>Contato (opcional)<input formControlName="contato" maxlength="120" /></label>
    @if (erro()) {
      <p class="alerta" role="alert">{{ erro() }}</p>
    }
    <div class="acoes">
      <button class="primary" [disabled]="ocupado()">
        {{ ocupado() ? 'Salvando…' : 'Salvar fornecedor' }}
      </button>
      <button type="button" class="secondary" [disabled]="ocupado()" (click)="cancelado.emit()">
        Voltar
      </button>
    </div>
  </form>`,
})
export class FornecedorForm {
  private readonly http = inject(HttpClient);
  readonly gravado = output<Fornecedor>();
  readonly cancelado = output<void>();
  readonly form = inject(FormBuilder).nonNullable.group({ nome: [''], documento: [''], contato: [''] });
  readonly erro = signal('');
  readonly ocupado = signal(false);
  async salvar() {
    if (this.ocupado()) return;
    const v = this.form.getRawValue();
    this.erro.set(v.nome.trim() ? '' : 'Informe o nome do fornecedor.');
    if (this.erro()) return;
    this.ocupado.set(true);
    try {
      this.gravado.emit(
        await firstValueFrom(
          this.http.post<Fornecedor>(api + '/fornecedores', {
            nome: v.nome.trim(),
            documento: v.documento.trim() || null,
            contato: v.contato.trim() || null,
          }),
        ),
      );
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
