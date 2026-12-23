-- Foco (TRD §5 y §11): ajustes, sesiones y pausas.
-- `btree_gist` permite comparar un uuid dentro de una restricción de exclusión; es una extensión de
-- confianza, así que la crea el dueño de la base sin ser superusuario.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
CREATE TABLE "pomodoro_pauses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"session_id" uuid NOT NULL,
	"paused_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resumed_at" timestamp with time zone,
	CONSTRAINT "pomodoro_pauses_ends_after_start" CHECK ("pomodoro_pauses"."resumed_at" >= "pomodoro_pauses"."paused_at")
);
--> statement-breakpoint
CREATE TABLE "pomodoro_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace_id" uuid,
	"task_id" uuid,
	"kind" text NOT NULL,
	"planned_minutes" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"status" text DEFAULT 'running' NOT NULL,
	"actor_client" text NOT NULL,
	"cycle_index" integer NOT NULL,
	"timer_generation" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "pomodoro_sessions_kind_valid" CHECK ("pomodoro_sessions"."kind" IN ('focus', 'break')),
	CONSTRAINT "pomodoro_sessions_status_valid" CHECK ("pomodoro_sessions"."status" IN ('running', 'paused', 'completed', 'abandoned')),
	CONSTRAINT "pomodoro_sessions_actor_client_valid" CHECK ("pomodoro_sessions"."actor_client" IN ('web', 'cli', 'mcp', 'system', 'automation')),
	CONSTRAINT "pomodoro_sessions_break_without_task" CHECK ("pomodoro_sessions"."kind" = 'focus' OR "pomodoro_sessions"."task_id" IS NULL),
	CONSTRAINT "pomodoro_sessions_task_with_workspace" CHECK (("pomodoro_sessions"."task_id" IS NULL) = ("pomodoro_sessions"."workspace_id" IS NULL)),
	CONSTRAINT "pomodoro_sessions_planned_minutes_valid" CHECK ("pomodoro_sessions"."planned_minutes" BETWEEN 1 AND 180),
	CONSTRAINT "pomodoro_sessions_ended_when_closed" CHECK (("pomodoro_sessions"."ended_at" IS NULL) = ("pomodoro_sessions"."status" IN ('running', 'paused'))),
	CONSTRAINT "pomodoro_sessions_ends_after_start" CHECK ("pomodoro_sessions"."ended_at" >= "pomodoro_sessions"."started_at"),
	CONSTRAINT "pomodoro_sessions_counters_valid" CHECK ("pomodoro_sessions"."cycle_index" >= CASE "pomodoro_sessions"."kind" WHEN 'focus' THEN 1 ELSE 0 END AND "pomodoro_sessions"."timer_generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pomodoro_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"focus_minutes" integer DEFAULT 25 NOT NULL,
	"short_break_minutes" integer DEFAULT 5 NOT NULL,
	"long_break_minutes" integer DEFAULT 15 NOT NULL,
	"long_break_every" integer DEFAULT 4 NOT NULL,
	"auto_start_break" boolean DEFAULT false NOT NULL,
	"auto_start_focus" boolean DEFAULT false NOT NULL,
	"sound" boolean DEFAULT true NOT NULL,
	CONSTRAINT "pomodoro_settings_minutes_valid" CHECK ("pomodoro_settings"."focus_minutes" BETWEEN 1 AND 180 AND "pomodoro_settings"."short_break_minutes" BETWEEN 1 AND 180 AND "pomodoro_settings"."long_break_minutes" BETWEEN 1 AND 180),
	CONSTRAINT "pomodoro_settings_long_break_every_valid" CHECK ("pomodoro_settings"."long_break_every" BETWEEN 1 AND 12)
);
--> statement-breakpoint
-- Ninguna versión anterior emitía eventos de foco: no hay filas que estas dos rechacen.
ALTER TABLE "events" DROP CONSTRAINT "events_account_scope";--> statement-breakpoint
ALTER TABLE "pomodoro_pauses" ADD CONSTRAINT "pomodoro_pauses_session_id_pomodoro_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."pomodoro_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pomodoro_sessions" ADD CONSTRAINT "pomodoro_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pomodoro_sessions" ADD CONSTRAINT "pomodoro_sessions_task_workspace_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "public"."tasks"("id","workspace_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pomodoro_settings" ADD CONSTRAINT "pomodoro_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pomodoro_sessions_single_active" ON "pomodoro_sessions" USING btree ("user_id") WHERE "pomodoro_sessions"."status" IN ('running', 'paused');--> statement-breakpoint
CREATE INDEX "pomodoro_sessions_user_started_idx" ON "pomodoro_sessions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "pomodoro_sessions_task_idx" ON "pomodoro_sessions" USING btree ("task_id");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_focus_actor_present" CHECK ("events"."type" NOT LIKE 'pomodoro.%' OR "events"."actor_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_account_scope" CHECK ("events"."workspace_id" IS NOT NULL OR "events"."type" = 'workspace.deleted' OR ("events"."type" LIKE 'pomodoro.%' AND num_nonnulls("events"."project_id", "events"."board_id", "events"."task_id") = 0));--> statement-breakpoint
-- Dos pausas de una sesión no se solapan ni hay dos abiertas (`resumed_at` nulo es un rango abierto).
-- La clase de operadores se nombra con el esquema de la extensión: puede estar ya instalada en otro.
DO $$
DECLARE ext text := (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'btree_gist');
BEGIN
  EXECUTE format('ALTER TABLE "pomodoro_pauses" ADD CONSTRAINT "pomodoro_pauses_no_overlap" EXCLUDE USING gist ("session_id" %I.gist_uuid_ops WITH =, tstzrange("paused_at", "resumed_at", ''[)'') WITH &&)', ext);
END $$;
