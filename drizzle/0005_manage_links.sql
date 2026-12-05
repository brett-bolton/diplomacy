ALTER TABLE "games" ADD COLUMN "creator_token_hashes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "creator_link_hash" text;