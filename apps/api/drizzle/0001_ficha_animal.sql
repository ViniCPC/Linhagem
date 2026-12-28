CREATE TYPE "public"."origem_animal" AS ENUM('REBANHO', 'EXTERNO');--> statement-breakpoint
CREATE TYPE "public"."sexo_animal" AS ENUM('F', 'M');--> statement-breakpoint
DROP INDEX "animais_brinco_ativo_idx";--> statement-breakpoint
ALTER TABLE "animais" ALTER COLUMN "brinco" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "origem" "origem_animal" DEFAULT 'REBANHO' NOT NULL;--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "sexo" "sexo_animal";--> statement-breakpoint
ALTER TABLE "animais" ADD COLUMN "raca" varchar(40);--> statement-breakpoint
CREATE UNIQUE INDEX "animais_brinco_local_idx" ON "animais" USING btree ("brinco") WHERE "animais"."origem" = 'REBANHO';--> statement-breakpoint
ALTER TABLE "animais" ADD CONSTRAINT "animais_brinco_local" CHECK ("animais"."origem" <> 'REBANHO' or "animais"."brinco" is not null);