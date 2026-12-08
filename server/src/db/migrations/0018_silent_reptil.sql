CREATE TABLE "agent_doc_attachments" (
	"agent_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"path" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "agent_doc_attachments_agent_id_repo_id_path_pk" PRIMARY KEY("agent_id","repo_id","path")
);
--> statement-breakpoint
CREATE TABLE "project_doc_scans" (
	"repo_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"commit_sha" text NOT NULL,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"total_found" integer NOT NULL,
	"docs" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_doc_attachments" (
	"skill_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"path" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "skill_doc_attachments_skill_id_repo_id_path_pk" PRIMARY KEY("skill_id","repo_id","path")
);
--> statement-breakpoint
ALTER TABLE "agent_doc_attachments" ADD CONSTRAINT "agent_doc_attachments_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_doc_attachments" ADD CONSTRAINT "agent_doc_attachments_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_doc_scans" ADD CONSTRAINT "project_doc_scans_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_doc_scans" ADD CONSTRAINT "project_doc_scans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_doc_attachments" ADD CONSTRAINT "skill_doc_attachments_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_doc_attachments" ADD CONSTRAINT "skill_doc_attachments_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_doc_attachments_repo_idx" ON "agent_doc_attachments" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "project_doc_scans_ws_idx" ON "project_doc_scans" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "skill_doc_attachments_repo_idx" ON "skill_doc_attachments" USING btree ("repo_id");