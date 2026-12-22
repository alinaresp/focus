-- TRUNCATE no dispara los triggers por fila que impiden borrar eventos (0002): sin este, vaciaría
-- el historial y las entregas pendientes del outbox sin pasar por ellos (fila 25 del plan de F0).
CREATE FUNCTION public.foco_events_no_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'los eventos no se vacían' USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_no_truncate
  BEFORE TRUNCATE ON public.events
  FOR EACH STATEMENT EXECUTE FUNCTION public.foco_events_no_truncate();
--> statement-breakpoint
CREATE TRIGGER event_outbox_no_truncate
  BEFORE TRUNCATE ON public.event_outbox
  FOR EACH STATEMENT EXECUTE FUNCTION public.foco_events_no_truncate();
