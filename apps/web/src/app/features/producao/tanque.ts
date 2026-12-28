import { Component, computed, inject } from '@angular/core';
import { Sessao } from '../../core/sessao';
import { Medicoes } from './medicoes';
@Component({
  imports: [Medicoes],
  template: `<main class="workspace">
    <div class="page-head">
      <div>
        <p class="kicker">Produção coletiva</p>
        <h1>Tanque</h1>
      </div>
    </div>
    <div class="coluna">
      <p class="nota">
        Total do tanque por dia. Este valor não é dividido entre os animais nem somado ao leite
        individual.
      </p>
      <app-medicoes
        rota="/tanque"
        rotaCorrecao="/tanque"
        identificacao="Tanque coletivo"
        [inteiros]="6"
        [podeLancar]="perfil() !== 'CONSULTA'"
        [podeCorrigir]="perfil() === 'ADMIN'"
      />
    </div>
  </main>`,
})
export class Tanque {
  private readonly sessao = inject(Sessao);
  readonly perfil = computed(() => this.sessao.usuario()?.perfil ?? 'CONSULTA');
}
