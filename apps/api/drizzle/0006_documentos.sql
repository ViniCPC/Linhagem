CREATE TABLE "documentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"animal_id" uuid,
	"lote_id" uuid,
	"nome" varchar(200) NOT NULL,
	"tipo" varchar(40) NOT NULL,
	"tamanho" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"chave" varchar(64) NOT NULL,
	"autor_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documentos_chave_unique" UNIQUE("chave"),
	CONSTRAINT "documentos_vinculo" CHECK (("documentos"."animal_id" is null) <> ("documentos"."lote_id" is null)),
	CONSTRAINT "documentos_tamanho" CHECK ("documentos"."tamanho" > 0)
);
--> statement-breakpoint
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_animal_id_animais_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_lote_id_lotes_id_fk" FOREIGN KEY ("lote_id") REFERENCES "public"."lotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_autor_id_usuarios_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documentos_animal_idx" ON "documentos" USING btree ("animal_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "documentos_lote_idx" ON "documentos" USING btree ("lote_id","sha256");