-- Las vecinas de un hueco al crear, mover o transferir una tarjeta (TRD D47): por columna y en orden
-- de posición, solo tarjetas (no subtareas).
CREATE INDEX "tasks_column_position_idx" ON "tasks" USING btree ("column_id","position") WHERE "tasks"."parent_id" IS NULL;