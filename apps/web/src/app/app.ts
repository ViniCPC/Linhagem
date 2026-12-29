import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon } from './shared/icon';
import { mensagem, Sessao } from './core/sessao';
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  templateUrl: './app.html',
})
export class App {
  readonly sessao = inject(Sessao);
  readonly ajuda = viewChild.required<ElementRef<HTMLDialogElement>>('ajuda');
  readonly erro = signal('');
  readonly saindo = signal(false);
  abrirAjuda() {
    this.ajuda().nativeElement.showModal();
  }
  recarregar() {
    location.reload();
  }
  async sair() {
    this.saindo.set(true);
    this.erro.set('');
    try {
      await this.sessao.sair();
    } catch (e) {
      if (this.sessao.usuario()) this.erro.set(mensagem(e));
    } finally {
      this.saindo.set(false);
    }
  }
}
