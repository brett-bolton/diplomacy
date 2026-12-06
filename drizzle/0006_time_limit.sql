ALTER TABLE "games" ADD COLUMN "time_limit_minutes" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "ends_at" timestamp with time zone;