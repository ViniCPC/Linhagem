CREATE TABLE "importacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"arquivo" varchar(120) NOT NULL,
	"resumo" varchar(64) NOT NULL,
	"linhas" jsonb NOT NULL,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"confirmada_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "pai_id" uuid;--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "mae_id" uuid;--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "filiacao_fonte" varchar(200);--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "filiacao_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "importacoes" ADD CONSTRAINT "importacoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "importacoes_expiracao_idx" ON "importacoes" USING btree ("expira_em");--> statement-breakpoint
ALTER TABLE "animais" ADD CONSTRAINT "animais_pai_id_animais_id_fk" FOREIGN KEY ("pai_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "animais" ADD CONSTRAINT "animais_mae_id_animais_id_fk" FOREIGN KEY ("mae_id") REFERENCES "public"."animais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "animais_pai_idx" ON "animais" USING btree ("pai_id");--> statement-breakpoint
CREATE INDEX "animais_mae_idx" ON "animais" USING btree ("mae_id");--> statement-breakpoint
ALTER TABLE "animais" ADD CONSTRAINT "animais_pais_distintos" CHECK ("animais"."pai_id" <> "animais"."id" and "animais"."mae_id" <> "animais"."id" and "animais"."pai_id" <> "animais"."mae_id");--> statement-breakpoint
ALTER TABLE "animais" ADD CONSTRAINT "animais_filiacao_fonte" CHECK (("animais"."pai_id" is null and "animais"."mae_id" is null) = ("animais"."filiacao_fonte" is null) and ("animais"."filiacao_fonte" is null) = ("animais"."filiacao_em" is null));