ALTER TABLE "ci_installations" ADD COLUMN "agent_version" integer;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "manifest_file" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_repo" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_pr_number" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_verdict" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_url" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "github_run_id" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "github_run_attempt" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_ws_github_run_uq" ON "agent_runs" USING btree ("workspace_id","github_run_id");