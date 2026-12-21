CREATE TABLE "event_outbox" (
	"event_id" uuid PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "events_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"workspace_id" uuid,
	"project_id" uuid,
	"board_id" uuid,
	"task_id" uuid,
	"type" text NOT NULL,
	"actor_id" uuid,
	"actor_client" text NOT NULL,
	"token_id" uuid,
	"client_label" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_actor_client_valid" CHECK ("events"."actor_client" IN ('web', 'cli', 'mcp', 'system', 'automation')),
	CONSTRAINT "events_actor_present" CHECK ("events"."actor_id" IS NOT NULL OR "events"."actor_client" IN ('system', 'automation')),
	CONSTRAINT "events_account_scope" CHECK ("events"."workspace_id" IS NOT NULL OR "events"."type" = 'workspace.deleted' OR "events"."type" LIKE 'pomodoro.%'),
	CONSTRAINT "events_workspace_deleted_unscoped" CHECK ("events"."type" <> 'workspace.deleted' OR "events"."workspace_id" IS NULL),
	CONSTRAINT "events_client_label_length" CHECK ("events"."client_label" IS NULL OR char_length("events"."client_label") <= 40)
);
--> statement-breakpoint
ALTER TABLE "event_outbox" ADD CONSTRAINT "event_outbox_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "events_seq_unique" ON "events" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "events_workspace_seq_idx" ON "events" USING btree ("workspace_id","seq");--> statement-breakpoint
CREATE INDEX "events_task_seq_idx" ON "events" USING btree ("task_id","seq");