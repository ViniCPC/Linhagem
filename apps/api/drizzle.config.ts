import { defineConfig } from 'drizzle-kit';
export default defineConfig({
  schema: './apps/api/src/plataforma/schema.ts',
  out: './apps/api/drizzle',
  dialect: 'postgresql',
});
