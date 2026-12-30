CREATE TABLE "knowledge_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"version" integer NOT NULL,
	"xml_content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "review_status" text DEFAULT 'not_required' NOT NULL;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_revisions_slug_version_idx" ON "knowledge_revisions" USING btree ("slug","version");--> statement-breakpoint
CREATE INDEX "artifacts_review_status_idx" ON "artifacts" USING btree ("review_status");