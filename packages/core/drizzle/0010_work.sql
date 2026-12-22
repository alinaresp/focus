CREATE TABLE "boards" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"folder_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boards_project_slug_unique" UNIQUE("project_id","slug"),
	CONSTRAINT "boards_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "boards_slug_format" CHECK ("boards"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"checklist_id" uuid NOT NULL,
	"text" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checklists" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"title" text NOT NULL,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "columns" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"board_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"color" text,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "columns_id_board_unique" UNIQUE("id","board_id"),
	CONSTRAINT "columns_category_valid" CHECK ("columns"."category" IN ('not_started', 'active', 'done', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "folders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "folders_id_project_unique" UNIQUE("id","project_id")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"color" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_workspace_slug_unique" UNIQUE("workspace_id","slug"),
	CONSTRAINT "projects_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "projects_slug_format" CHECK ("projects"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_id_workspace_unique" UNIQUE("id","workspace_id")
);
--> statement-breakpoint
CREATE TABLE "task_assignees" (
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_assignees_task_id_user_id_pk" PRIMARY KEY("task_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "task_tags" (
	"task_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	CONSTRAINT "task_tags_task_id_tag_id_pk" PRIMARY KEY("task_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"board_id" uuid NOT NULL,
	"column_id" uuid,
	"parent_id" uuid,
	"title" text NOT NULL,
	"description_md" text DEFAULT '' NOT NULL,
	"priority" text DEFAULT 'none' NOT NULL,
	"start_date" date,
	"start_time" time,
	"due_date" date,
	"due_time" time,
	"estimate_minutes" integer,
	"position" text NOT NULL,
	"created_by" uuid,
	"completed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_workspace_number_unique" UNIQUE("workspace_id","number"),
	CONSTRAINT "tasks_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "tasks_id_board_unique" UNIQUE("id","board_id"),
	CONSTRAINT "tasks_column_unless_trashed" CHECK ("tasks"."column_id" IS NOT NULL OR "tasks"."deleted_at" IS NOT NULL),
	CONSTRAINT "tasks_number_positive" CHECK ("tasks"."number" >= 1),
	CONSTRAINT "tasks_priority_valid" CHECK ("tasks"."priority" IN ('none', 'low', 'medium', 'high', 'urgent')),
	CONSTRAINT "tasks_not_own_parent" CHECK ("tasks"."parent_id" <> "tasks"."id"),
	CONSTRAINT "tasks_start_time_needs_date" CHECK ("tasks"."start_time" IS NULL OR "tasks"."start_date" IS NOT NULL),
	CONSTRAINT "tasks_due_time_needs_date" CHECK ("tasks"."due_time" IS NULL OR "tasks"."due_date" IS NOT NULL),
	CONSTRAINT "tasks_estimate_non_negative" CHECK ("tasks"."estimate_minutes" IS NULL OR "tasks"."estimate_minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_project_workspace_fk" FOREIGN KEY ("project_id","workspace_id") REFERENCES "public"."projects"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_folder_project_fk" FOREIGN KEY ("folder_id","project_id") REFERENCES "public"."folders"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_checklist_id_checklists_id_fk" FOREIGN KEY ("checklist_id") REFERENCES "public"."checklists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklists" ADD CONSTRAINT "checklists_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "columns" ADD CONSTRAINT "columns_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_tags" ADD CONSTRAINT "task_tags_task_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "public"."tasks"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_tags" ADD CONSTRAINT "task_tags_tag_fk" FOREIGN KEY ("tag_id","workspace_id") REFERENCES "public"."tags"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_board_workspace_fk" FOREIGN KEY ("board_id","workspace_id") REFERENCES "public"."boards"("id","workspace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "boards_folder_idx" ON "boards" USING btree ("folder_id");--> statement-breakpoint
CREATE INDEX "checklist_items_checklist_idx" ON "checklist_items" USING btree ("checklist_id");--> statement-breakpoint
CREATE INDEX "checklists_task_idx" ON "checklists" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "columns_board_idx" ON "columns" USING btree ("board_id");--> statement-breakpoint
CREATE INDEX "folders_project_idx" ON "folders" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_workspace_name_unique" ON "tags" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "task_assignees_user_idx" ON "task_assignees" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "task_tags_tag_idx" ON "task_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "tasks_board_column_idx" ON "tasks" USING btree ("board_id","column_id");--> statement-breakpoint
CREATE INDEX "tasks_parent_idx" ON "tasks" USING btree ("parent_id");--> statement-breakpoint
-- Lo que drizzle no declara (TRD §5).
-- Las posiciones son claves de `fractional-indexing`: se ordenan byte a byte, no según el idioma
-- de la base (con otra collation, "Zz" y "a0" saldrían al revés).
ALTER TABLE "folders" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
ALTER TABLE "boards" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
ALTER TABLE "columns" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
ALTER TABLE "checklists" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
ALTER TABLE "checklist_items" ALTER COLUMN "position" SET DATA TYPE text COLLATE "C";--> statement-breakpoint
-- La columna de una tarea es de su tablero. Borrar una columna con tareas vivas falla (quedarían sin
-- columna: `tasks_column_unless_trashed`); las de la papelera se quedan sin ella y al restaurarse van
-- a la primera del tablero (PRD §8.3).
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_column_board_fk"
  FOREIGN KEY ("column_id", "board_id") REFERENCES "public"."columns"("id", "board_id")
  ON DELETE SET NULL ("column_id");--> statement-breakpoint
-- El id de una tarea no cambia: las subtareas, los grants, los eventos y el trigger de nivel único
-- lo dan por fijo.
CREATE FUNCTION public.foco_task_id_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'task ids are immutable'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'tasks_id_immutable';
END
$$;--> statement-breakpoint
CREATE TRIGGER tasks_id_immutable
  BEFORE UPDATE OF id ON public.tasks
  FOR EACH ROW
  WHEN (OLD.id IS DISTINCT FROM NEW.id)
  EXECUTE FUNCTION public.foco_task_id_immutable();--> statement-breakpoint
-- Una subtarea está en el tablero de su padre (y así en su workspace). Diferida: una transferencia
-- mueve padre y subtareas en la misma transacción, en cualquier orden.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_same_board_fk"
  FOREIGN KEY ("parent_id", "board_id") REFERENCES "public"."tasks"("id", "board_id")
  DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
-- Subtareas de un solo nivel (D26): el padre no puede tener padre y una tarea con subtareas no
-- puede pasar a tenerlo. El trigger escribe en la fila del padre (sin cambiarla): un cambio
-- concurrente del padre de esa tarea, que también la escribe, espera a esta transacción y, al
-- seguir, ve la subtarea nueva (READ COMMITTED) o falla por serialización (REPEATABLE READ, que no
-- la vería); con solo un bloqueo de lectura, REPEATABLE READ dejaría pasar los dos. La propia fila,
-- al actualizarse, ya está bloqueada antes del trigger. Un padre que esta transacción no ve (otra
-- aún sin confirmar) se rechaza: si no, dos altas a la vez podrían encadenar dos niveles.
CREATE FUNCTION public.foco_task_single_level() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  grandparent uuid;
BEGIN
  UPDATE public.tasks SET position = position WHERE id = NEW.parent_id
    RETURNING parent_id INTO grandparent;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'parent task % does not exist', NEW.parent_id
      USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'tasks_parent_same_board_fk';
  END IF;
  IF grandparent IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.tasks WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'subtasks have a single level'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tasks_single_level';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER tasks_single_level
  BEFORE INSERT OR UPDATE OF parent_id ON public.tasks
  FOR EACH ROW
  WHEN (NEW.parent_id IS NOT NULL)
  EXECUTE FUNCTION public.foco_task_single_level();--> statement-breakpoint
-- Los recursos de un grant ya existen (0007 la dejó vacía): proyectos y tareas con su workspace.
CREATE OR REPLACE VIEW public.grant_targets AS
  SELECT 'project'::text AS resource_type, id AS resource_id, workspace_id FROM public.projects
  UNION ALL
  SELECT 'task'::text AS resource_type, id AS resource_id, workspace_id FROM public.tasks;
