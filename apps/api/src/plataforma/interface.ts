import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Express, NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const politica = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const daApi = (caminho: string) => /^\/api(\/|$)/.test(caminho);
/** Entrega as telas pela mesma origem da API. Uma versão é um só pacote. */
export function publicarInterface(app: NestExpressApplication, pasta = 'dist/web/browser') {
  const raiz = resolve(pasta);
  const pagina = join(raiz, 'index.html');
  if (!existsSync(pagina)) throw new Error('Interface ausente. Execute npm run build.');
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!daApi(req.path)) res.set({ 'Content-Security-Policy': politica, 'Cache-Control': 'no-cache' });
    next();
  });
  app.useStaticAssets(raiz, {
    index: false,
    setHeaders: (res, arquivo) =>
      // O nome muda com o conteúdo. A página, que aponta para os nomes, é sempre conferida.
      res.set(
        'Cache-Control',
        /-[A-Z0-9]{8}\.(js|css)$/.test(arquivo) ? 'public, max-age=31536000, immutable' : 'no-cache',
      ),
  });
  const servidor: Express = app.getHttpAdapter().getInstance();
  // Um arquivo ausente responde 404. Só os endereços das telas recebem a página.
  servidor.get(/^[^.]*$/, (req, res, next) => (daApi(req.path) ? next() : res.sendFile(pagina)));
}
