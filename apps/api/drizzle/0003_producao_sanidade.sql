CREATE TYPE "public"."tipo_ocorrencia" AS ENUM('OBSERVACAO', 'DIAGNOSTICO');--> statement-breakpoint
CREATE TABLE "coletas_tanque" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"data" date NOT NULL,
	"litros" numeric(8, 2) NOT NULL,
	"origem" varchar(120) NOT NULL,
	"autor_id" uuid NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "coletas_tanque_litros" CHECK ("coletas_tanque"."litros" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lactacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid NOT NULL,
	"inicio" date NOT NULL,
	"fim" date,
	"versao" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "lactacoes_intervalo" CHECK ("lactacoes"."fim" > "lactacoes"."inicio")
);
--> statement-breakpoint
CREATE TABLE "lactacoes_pendentes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid NOT NULL,
	"informada_em" date NOT NULL,
	"fonte" varchar(200) NOT NULL,
	"resolvida_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ocorrencias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid NOT NULL,
	"data" date NOT NULL,
	"tipo" "tipo_ocorrencia" NOT NULL,
	"descricao" varchar(2000) NOT NULL,
	"categoria" varchar(60),
	"responsavel" varchar(120) NOT NULL,
	"autor_id" uuid NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "producoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid NOT NULL,
	"data" date NOT NULL,
	"litros" numeric(5, 2) NOT NULL,
	"origem" varchar(120) NOT NULL,
	"autor_id" uuid NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "producoes_litros" CHECK ("producoes"."litros" >= 0)
);
--> statement-breakpoint
ALTER TABLE "coletas_tanque" ADD CONSTRAINT "coletas_tanque_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lactacoes" ADD CONSTRAINT "lactacoes_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lactacoes_pendentes" ADD CONSTRAINT "lactacoes_pendentes_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocorrencias" ADD CONSTRAINT "ocorrencias_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocorrencias" ADD CONSTRAINT "ocorrencias_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "producoes" ADD CONSTRAINT "producoes_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "producoes" ADD CONSTRAINT "producoes_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "coletas_tanque_dia_idx" ON "coletas_tanque" USING btree ("data");--> statement-breakpoint
CREATE INDEX "lactacoes_animal_idx" ON "lactacoes" USING btree ("animal_id","inicio");--> statement-breakpoint
CREATE UNIQUE INDEX "lactacoes_pendentes_animal_idx" ON "lactacoes_pendentes" USING btree ("animal_id") WHERE "lactacoes_pendentes"."resolvida_em" is null;--> statement-breakpoint
CREATE INDEX "ocorrencias_animal_idx" ON "ocorrencias" USING btree ("animal_id","data");--> statement-breakpoint
CREATE UNIQUE INDEX "producoes_animal_dia_idx" ON "producoes" USING btree ("animal_id","data");--> statement-breakpoint
-- Escrito à mão. Impede períodos sobrepostos e duas lactações abertas do mesmo animal.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "lactacoes" ADD CONSTRAINT "lactacoes_sem_sobreposicao" EXCLUDE USING gist ("animal_id" WITH =, daterange("inicio", "fim", '[)') WITH &&);
