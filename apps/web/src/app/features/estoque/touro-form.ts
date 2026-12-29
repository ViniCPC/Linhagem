import { HttpClient } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { api, mensagem } from '../../core/sessao';
import { hoje } from '../../shared/medidas';
import { rotulo, type Animal, type Lista } from '../rebanho/animal';
@Component({
  selector: 'app-touro-form',
  imports: [ReactiveFormsModule],
  templateUrl: './touro-form.html',
})
export class TouroForm {
  private readonly http = inject(HttpClient);
  readonly gravado = output<string>();
  readonly cancelado = output<void>();
  readonly rotulo = rotulo;
  readonly hoje = hoje;
  readonly existente = signal(false);
  readonly escolhido = signal<Animal | null>(null);
  readonly achados = signal<Lista<Animal> | null>(null);
  readonly form = inject(FormBuilder).nonNullable.group({
    nome: [''],
    raca: ['HOLANDESA'],
    nascimento: [''],
    central: [''],
    codigo: [''],
  });
  readonly erro = signal('');
  readonly ocupado = signal(false);
  alternar(existente: boolean) {
    this.existente.set(existente);
    this.escolhido.set(null);
    this.achados.set(null);
    this.erro.set('');
  }
  async procurar(texto: string) {
    this.erro.set('');
    if (!texto.trim()) return;
    try {
      this.achados.set(
        await firstValueFrom(
          this.http.get<Lista<Animal>>(api + '/animais', {
            params: {
              busca: texto.trim(),
              situacao: 'todos',
              origem: 'TODAS',
              sexo: 'M',
              limite: 8,
            },
          }),
        ),
      );
    } catch (e) {
      this.erro.set(mensagem(e));
    }
  }
  escolher(a: Animal | null) {
    this.escolhido.set(a);
    this.achados.set(null);
  }
  async salvar() {
    if (this.ocupado()) return;
    const v = this.form.getRawValue(),
      animal = this.escolhido();
    this.erro.set(
      this.existente() && !animal
        ? 'Busque e escolha o animal.'
        : !this.existente() && !v.nome.trim()
          ? 'Informe o nome do touro.'
          : v.nascimento > hoje()
            ? 'O nascimento não pode estar no futuro.'
            : !v.central.trim() || !v.codigo.trim()
              ? 'Informe a central e o código do touro.'
              : '',
    );
    if (this.erro()) return;
    this.ocupado.set(true);
    const perfil = { central: v.central.trim(), codigo: v.codigo.trim() };
    try {
      await firstValueFrom(
        this.http.post(
          api + '/touros',
          animal
            ? { animalId: animal.id, ...perfil }
            : {
                nome: v.nome.trim(),
                raca: v.raca || null,
                nascimento: v.nascimento || null,
                ...perfil,
              },
        ),
      );
      this.gravado.emit(animal ? rotulo(animal) : v.nome.trim());
    } catch (e) {
      this.erro.set(mensagem(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
