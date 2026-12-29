import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { App } from './app/app';
import { interceptor, proteger, protegerAdmin } from './app/core/sessao';
bootstrapApplication(App, {
  providers: [
    provideHttpClient(withInterceptors([interceptor])),
    provideRouter([
      {
        path: 'entrar',
        loadComponent: () => import('./app/features/entrada/entrada').then((m) => m.Entrada),
      },
      {
        path: 'rebanho',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/rebanho/rebanho').then((m) => m.Rebanho),
      },
      {
        path: 'painel',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/painel/painel').then((m) => m.PaginaPainel),
      },
      { path: 'relatorios', pathMatch: 'full', redirectTo: 'relatorios/rebanho' },
      {
        path: 'relatorios/:tipo',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/relatorios/relatorios').then((m) => m.Relatorios),
      },
      {
        path: 'usuarios',
        canActivate: [protegerAdmin],
        loadComponent: () => import('./app/features/usuarios/usuarios').then((m) => m.Usuarios),
      },
      {
        path: 'auditoria',
        canActivate: [protegerAdmin],
        loadComponent: () => import('./app/features/auditoria/auditoria').then((m) => m.Auditoria),
      },
      {
        path: 'tanque',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/producao/tanque').then((m) => m.Tanque),
      },
      {
        path: 'estoque',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/estoque/estoque').then((m) => m.Estoque),
      },
      {
        path: 'estoque/lotes/:id',
        canActivate: [proteger],
        loadComponent: () => import('./app/features/estoque/lote').then((m) => m.PaginaLote),
      },
      ...['importacao', 'importacao/:id'].map((path) => ({
        path,
        canActivate: [protegerAdmin],
        loadComponent: () => import('./app/features/importacao/importacao').then((m) => m.Importacao),
      })),
      { path: '', pathMatch: 'full', redirectTo: 'rebanho' },
      { path: '**', redirectTo: 'rebanho' },
    ]),
  ],
}).catch(() => console.error('Não foi possível abrir o Caderno Rural.'));
