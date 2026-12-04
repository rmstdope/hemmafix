CREATE TYPE "public"."cooldown_unit" AS ENUM('minute', 'hour', 'day');--> statement-breakpoint
ALTER TABLE "chore" ADD COLUMN "cooldown_unit" "cooldown_unit";--> statement-breakpoint
ALTER TABLE "chore" ADD COLUMN "cooldown_interval" integer;--> statement-breakpoint
ALTER TABLE "chore" ADD CONSTRAINT "chore_cooldown_check" CHECK (("chore"."cooldown_unit" is null and "chore"."cooldown_interval" is null) or ("chore"."cooldown_unit" is not null and "chore"."cooldown_interval" is not null and "chore"."cooldown_interval" between 1 and 365));