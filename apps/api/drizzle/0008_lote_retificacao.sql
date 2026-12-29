ALTER TABLE "lotes" ADD COLUMN "ativo" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "resultados_inseminacao" ADD COLUMN "retifica_id" uuid;--> statement-breakpoint
ALTER TABLE "resultados_inseminacao" ADD CONSTRAINT "resultados_inseminacao_retifica_id_resultados_inseminacao_id_fk" FOREIGN KEY ("retifica_id") REFERENCES "public"."resultados_inseminacao"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resultados_inseminacao" ADD CONSTRAINT "resultados_inseminacao_retifica_id_unique" UNIQUE("retifica_id");
--> statement-breakpoint
-- A saída e o evento são criados na mesma transação. Conferir o vínculo no commit.
ALTER TABLE "movimentos" ALTER CONSTRAINT "movimentos_inseminacao_id_inseminacoes_id_fk" DEFERRABLE INITIALLY DEFERRED;
