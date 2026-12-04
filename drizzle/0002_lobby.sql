ALTER TABLE "games" ALTER COLUMN "player_count" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "lobby" jsonb;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "invite_token" text;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "plays" boolean DEFAULT true NOT NULL;