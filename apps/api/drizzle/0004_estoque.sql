CREATE TYPE "public"."situacao_custo" AS ENUM('DESCONHECIDO', 'INFORMADO', 'DOACAO');--> statement-breakpoint
CREATE TYPE "public"."tipo_movimento" AS ENUM('ENTRADA', 'SAIDA', 'AJUSTE_ENTRADA', 'AJUSTE_SAIDA', 'ESTORNO');--> statement-breakpoint
CREATE TABLE "chaves_idempotencia" (
	"usuario_id" uuid NOT NULL,
	"chave" uuid NOT NULL,
	"resumo" varchar(64) NOT NULL,
	"resposta" jsonb,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chaves_idempotencia_usuario_id_chave_pk" PRIMARY KEY("usuario_id","chave")
);
--> statement-breakpoint
CREATE TABLE "fornecedores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" varchar(120) NOT NULL,
	"documento" varchar(14),
	"contato" varchar(120),
	CONSTRAINT "fornecedores_documento_unique" UNIQUE("documento")
);
--> statement-breakpoint
CREATE TABLE "lotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"touro_id" uuid NOT NULL,
	"fornecedor_id" uuid NOT NULL,
	"codigo" varchar(60) NOT NULL,
	"localizacao" varchar(120) NOT NULL,
	"custo_situacao" "situacao_custo" NOT NULL,
	"custo_centavos" integer,
	"saldo" integer DEFAULT 0 NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "lotes_saldo" CHECK ("lotes"."saldo" >= 0),
	CONSTRAINT "lotes_custo" CHECK (("lotes"."custo_situacao" = 'DESCONHECIDO') = ("lotes"."custo_centavos" is null) and ("lotes"."custo_situacao" <> 'DOACAO' or "lotes"."custo_centavos" = 0) and "lotes"."custo_centavos" >= 0)
);
--> statement-breakpoint
CREATE TABLE "movimentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ordem" bigserial NOT NULL,
	"lote_id" uuid NOT NULL,
	"tipo" "tipo_movimento" NOT NULL,
	"variacao" integer NOT NULL,
	"saldo_apos" integer NOT NULL,
	"motivo" varchar(300) NOT NULL,
	"estorna_id" uuid,
	"inseminacao_id" uuid,
	"autor_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movimentos_estorno_unico" UNIQUE("estorna_id"),
	CONSTRAINT "movimentos_saldo" CHECK ("movimentos"."saldo_apos" >= 0),
	CONSTRAINT "movimentos_estorno" CHECK (("movimentos"."tipo" = 'ESTORNO') = ("movimentos"."estorna_id" is not null)),
	CONSTRAINT "movimentos_sinal" CHECK ("movimentos"."variacao" <> 0 and case when "movimentos"."tipo" in ('ENTRADA', 'AJUSTE_ENTRADA') then "movimentos"."variacao" > 0 when "movimentos"."tipo" in ('SAIDA', 'AJUSTE_SAIDA') then "movimentos"."variacao" < 0 else true end)
);
--> statement-breakpoint
CREATE TABLE "touros" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid NOT NULL,
	"central" varchar(80) NOT NULL,
	"codigo" varchar(40) NOT NULL,
	CONSTRAINT "touros_animal_id_unique" UNIQUE("animal_id")
);
--> statement-breakpoint
ALTER TABLE "chaves_idempotencia" ADD CONSTRAINT "chaves_idempotencia_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lotes" ADD CONSTRAINT "lotes_touro_id_touros_id_fk" FOREIGN KEY ("touro_id") REFERENCES "public"."touros"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lotes" ADD CONSTRAINT "lotes_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_lote_id_lotes_id_fk" FOREIGN KEY ("lote_id") REFERENCES "public"."lotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_estorna_id_movimentos_id_fk" FOREIGN KEY ("estorna_id") REFERENCES "public"."movimentos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentos" ADD CONSTRAINT "movimentos_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "touros" ADD CONSTRAINT "touros_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fornecedores_nome_idx" ON "fornecedores" USING btree (lower("nome"));--> statement-breakpoint
CREATE UNIQUE INDEX "lotes_codigo_idx" ON "lotes" USING btree ("fornecedor_id","touro_id","codigo");--> statement-breakpoint
CREATE INDEX "lotes_touro_idx" ON "lotes" USING btree ("touro_id");--> statement-breakpoint
CREATE INDEX "movimentos_lote_idx" ON "movimentos" USING btree ("lote_id","ordem");--> statement-breakpoint
CREATE UNIQUE INDEX "touros_codigo_idx" ON "touros" USING btree (lower("central"),"codigo");