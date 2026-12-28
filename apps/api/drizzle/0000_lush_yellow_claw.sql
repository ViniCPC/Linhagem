CREATE TYPE "public"."perfil" AS ENUM('ADMIN', 'OPERADOR', 'CONSULTA');--> statement-breakpoint
CREATE TABLE "animais" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brinco" varchar(40) NOT NULL,
	"nome" varchar(120),
	"nascimento" date,
	"arquivado" boolean DEFAULT false NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "animais_brinco_canonico" CHECK ("animais"."brinco" <> '' and "animais"."brinco" = upper(trim("animais"."brinco")))
);
--> statement-breakpoint
CREATE TABLE "auditoria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"autor_id" uuid,
	"instante" timestamp with time zone DEFAULT now() NOT NULL,
	"entidade" varchar(30) NOT NULL,
	"entidade_id" uuid NOT NULL,
	"acao" varchar(60) NOT NULL,
	"motivo" varchar(300) NOT NULL,
	"detalhes" jsonb
);
--> statement-breakpoint
CREATE TABLE "sessoes" (
	"resumo" varchar(64) PRIMARY KEY NOT NULL,
	"usuario_id" uuid NOT NULL,
	"ultima_atividade" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tentativas_login" (
	"chave" text PRIMARY KEY NOT NULL,
	"quantidade" integer NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" varchar(120) NOT NULL,
	"email" varchar(254) NOT NULL,
	"senha_hash" text NOT NULL,
	"perfil" "perfil" NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessoes" ADD CONSTRAINT "sessoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "animais_brinco_ativo_idx" ON "animais" USING btree ("brinco") WHERE not "animais"."arquivado";--> statement-breakpoint
CREATE INDEX "auditoria_entidade_idx" ON "auditoria" USING btree ("entidade","entidade_id","instante");--> statement-breakpoint
CREATE INDEX "sessoes_usuario_idx" ON "sessoes" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "sessoes_expiracao_idx" ON "sessoes" USING btree ("expira_em");--> statement-breakpoint
CREATE INDEX "tentativas_expiracao_idx" ON "tentativas_login" USING btree ("expira_em");