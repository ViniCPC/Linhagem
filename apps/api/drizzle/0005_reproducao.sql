CREATE TYPE "public"."origem_inseminacao" AS ENUM('ATUAL', 'HISTORICO');--> statement-breakpoint
CREATE TYPE "public"."situacao_resultado" AS ENUM('PRENHE', 'VAZIA', 'INCONCLUSIVO', 'OUTRO');--> statement-breakpoint
CREATE TABLE "inseminacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"matriz_id" uuid NOT NULL,
	"origem" "origem_inseminacao" NOT NULL,
	"data" date,
	"lote_id" uuid,
	"touro_id" uuid,
	"referencia" varchar(200),
	"autor_id" uuid NOT NULL,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelada_em" timestamp with time zone,
	"cancelada_por" uuid,
	"cancelamento_motivo" varchar(300),
	"dose_usada" boolean,
	CONSTRAINT "inseminacoes_origem" CHECK (case when "inseminacoes"."origem" = 'ATUAL' then "inseminacoes"."lote_id" is not null and "inseminacoes"."touro_id" is not null and "inseminacoes"."data" is not null and "inseminacoes"."referencia" is null else "inseminacoes"."lote_id" is null and "inseminacoes"."referencia" is not null end),
	CONSTRAINT "inseminacoes_cancelamento" CHECK (("inseminacoes"."cancelada_em" is null) = ("inseminacoes"."cancelada_por" is null) and ("inseminacoes"."cancelada_em" is null) = ("inseminacoes"."cancelamento_motivo" is null) and ("inseminacoes"."dose_usada" is not null) = ("inseminacoes"."cancelada_em" is not null and "inseminacoes"."origem" = 'ATUAL'))
);
--> statement-breakpoint
CREATE TABLE "partos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mae_id" uuid NOT NULL,
	"data" date NOT NULL,
	"inseminacao_id" uuid,
	"pai_confirmado" boolean NOT NULL,
	"observacao" varchar(1000),
	"autor_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelado_em" timestamp with time zone,
	"cancelado_por" uuid,
	"cancelamento_motivo" varchar(300),
	CONSTRAINT "partos_pai" CHECK (not "partos"."pai_confirmado" or "partos"."inseminacao_id" is not null),
	CONSTRAINT "partos_cancelamento" CHECK (("partos"."cancelado_em" is null) = ("partos"."cancelado_por" is null) and ("partos"."cancelado_em" is null) = ("partos"."cancelamento_motivo" is null))
);
--> statement-breakpoint
CREATE TABLE "partos_crias" (
	"parto_id" uuid NOT NULL,
	"animal_id" uuid NOT NULL,
	"anterior" jsonb NOT NULL,
	"vigente" boolean DEFAULT true NOT NULL,
	CONSTRAINT "partos_crias_parto_id_animal_id_pk" PRIMARY KEY("parto_id","animal_id")
);
--> statement-breakpoint
CREATE TABLE "resultados_inseminacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inseminacao_id" uuid NOT NULL,
	"data" date NOT NULL,
	"resultado" "situacao_resultado" NOT NULL,
	"observacao" varchar(1000),
	"responsavel" varchar(120) NOT NULL,
	"autor_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resultados_outro" CHECK ("resultados_inseminacao"."resultado" <> 'OUTRO' or "resultados_inseminacao"."observacao" is not null)
);
--> statement-breakpoint
ALTER TABLE "inseminacoes" ADD CONSTRAINT "inseminacoes_matriz_id_animais_id_fk" FOREIGN KEY ("matriz_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inseminacoes" ADD CONSTRAINT "inseminacoes_lote_id_lotes_id_fk" FOREIGN KEY ("lote_id") REFERENCES "public"."lotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inseminacoes" ADD CONSTRAINT "inseminacoes_touro_id_touros_id_fk" FOREIGN KEY ("touro_id") REFERENCES "public"."touros"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inseminacoes" ADD CONSTRAINT "inseminacoes_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inseminacoes" ADD CONSTRAINT "inseminacoes_cancelada_por_usuarios_id_fk" FOREIGN KEY ("cancelada_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos" ADD CONSTRAINT "partos_mae_id_animais_id_fk" FOREIGN KEY ("mae_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos" ADD CONSTRAINT "partos_inseminacao_id_inseminacoes_id_fk" FOREIGN KEY ("inseminacao_id") REFERENCES "public"."inseminacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos" ADD CONSTRAINT "partos_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos" ADD CONSTRAINT "partos_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos_crias" ADD CONSTRAINT "partos_crias_parto_id_partos_id_fk" FOREIGN KEY ("parto_id") REFERENCES "public"."partos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partos_crias" ADD CONSTRAINT "partos_crias_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resultados_inseminacao" ADD CONSTRAINT "resultados_inseminacao_inseminacao_id_inseminacoes_id_fk" FOREIGN KEY ("inseminacao_id") REFERENCES "public"."inseminacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resultados_inseminacao" ADD CONSTRAINT "resultados_inseminacao_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inseminacoes_matriz_idx" ON "inseminacoes" USING btree ("matriz_id","data");--> statement-breakpoint
CREATE UNIQUE INDEX "partos_mae_dia_idx" ON "partos" USING btree ("mae_id","data") WHERE "partos"."cancelado_em" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "partos_inseminacao_idx" ON "partos" USING btree ("inseminacao_id") WHERE "partos"."cancelado_em" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "partos_crias_animal_idx" ON "partos_crias" USING btree ("animal_id") WHERE "partos_crias"."vigente";--> statement-breakpoint
CREATE INDEX "resultados_inseminacao_idx" ON "resultados_inseminacao" USING btree ("inseminacao_id","data");--> statement-breakpoint
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_inseminacao_id_inseminacoes_id_fk" FOREIGN KEY ("inseminacao_id") REFERENCES "public"."inseminacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "movimentos_inseminacao_idx" ON "movimentos" USING btree ("inseminacao_id","tipo");