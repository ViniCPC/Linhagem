import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, firstValueFrom, tap, throwError } from 'rxjs';
export type Perfil = 'ADMIN' | 'OPERADOR' | 'CONSULTA';
export interface Usuario {
  id: string;
  nome: string;
  perfil: Perfil;
}
export const perfisNomes: Record<Perfil, string> = {
  ADMIN: 'Administrador',
  OPERADOR: 'Operador',
  CONSULTA: 'Consulta',
};
export const api = '/api/v1';
export function mensagem(erro: unknown) {
  return erro instanceof HttpErrorResponse && typeof erro.error?.mensagem === 'string'
    ? erro.error.mensagem
    : 'Não foi possível conectar ao sistema. Tente novamente.';
}
@Injectable({ providedIn: 'root' })
export class Sessao {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly usuario = signal<Usuario | null>(null);
  readonly aviso = signal('');
  readonly versao = signal('');
  /** A API foi atualizada enquanto esta tela estava aberta. */
  readonly desatualizada = signal(false);
  token = '';
  private relogio?: ReturnType<typeof setTimeout>;
  agendar(instante: string | null) {
    if (!instante) return;
    clearTimeout(this.relogio);
    this.relogio = setTimeout(
      () => this.expirar(),
      Math.max(0, new Date(instante).getTime() - Date.now()),
    );
  }
  conferirVersao(versao: string | null) {
    if (!versao) return;
    if (!this.versao()) this.versao.set(versao);
    else if (this.versao() !== versao) this.desatualizada.set(true);
  }
  limpar() {
    clearTimeout(this.relogio);
    this.usuario.set(null);
    this.token = '';
  }
  expirar() {
    this.limpar();
    this.aviso.set('Sua sessão expirou. Entre novamente.');
    void this.router.navigateByUrl('/entrar');
  }
  async carregar() {
    const resposta = await firstValueFrom(
      this.http.get<Usuario>(api + '/auth/eu', { observe: 'response' }),
    );
    this.token = resposta.headers.get('X-CSRF-Token') || '';
    this.usuario.set(resposta.body);
  }
  async entrar(email: string, senha: string) {
    const { csrfToken } = await firstValueFrom(this.http.get<{ csrfToken: string }>(api + '/auth/csrf'));
    const resposta = await firstValueFrom(
      this.http.post<Usuario>(
        api + '/auth/login',
        { email, senha },
        { headers: { 'X-CSRF-Token': csrfToken }, observe: 'response' },
      ),
    );
    this.token = resposta.headers.get('X-CSRF-Token') || '';
    this.usuario.set(resposta.body);
    this.aviso.set('');
    await this.router.navigateByUrl('/rebanho');
  }
  async sair() {
    await firstValueFrom(this.http.post<void>(api + '/auth/logout', {}));
    this.limpar();
    this.aviso.set('Você saiu do sistema.');
    await this.router.navigateByUrl('/entrar');
  }
}
function exigirSessao(admin: boolean) {
  const sessao = inject(Sessao),
    router = inject(Router);
  return (async () => {
    try {
      if (!sessao.usuario()) await sessao.carregar();
      return !admin || sessao.usuario()?.perfil === 'ADMIN' || router.parseUrl('/rebanho');
    } catch (e) {
      if (!(e instanceof HttpErrorResponse) || e.status !== 401) sessao.aviso.set(mensagem(e));
      return router.parseUrl('/entrar');
    }
  })();
}
export const proteger: CanActivateFn = () => exigirSessao(false);
export const protegerAdmin: CanActivateFn = () => exigirSessao(true);
export const interceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(api + '/')) return next(req);
  const sessao = inject(Sessao);
  if (sessao.token && !['GET', 'HEAD'].includes(req.method) && !req.headers.has('X-CSRF-Token')) {
    req = req.clone({ setHeaders: { 'X-CSRF-Token': sessao.token } });
  }
  return next(req).pipe(
    tap((event) => {
      if (!('headers' in event)) return;
      sessao.agendar(event.headers.get('X-Sessao-Expira'));
      sessao.conferirVersao(event.headers.get('X-Versao'));
    }),
    catchError((e) => {
      if (e.status === 401 && sessao.usuario() && !req.url.endsWith('/login')) sessao.expirar();
      return throwError(() => e);
    }),
  );
};
