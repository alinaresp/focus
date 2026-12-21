-- Recursos a los que puede apuntar un grant, con su workspace (TRD §5). `core` resuelve aquí el
-- workspace de un recurso antes de invitar o aceptar, para que un grant nunca apunte fuera del
-- workspace de su invitación. Hasta que existan `projects` y `tasks` (F1) está vacía: ninguna
-- invitación con grant pasa; F1 la redefine sobre esas tablas.
CREATE VIEW public.grant_targets AS
  SELECT NULL::text AS resource_type, NULL::uuid AS resource_id, NULL::uuid AS workspace_id
  WHERE false;
