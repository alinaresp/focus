-- Outbox de eventos (TRD §7, punto 2): cada evento insertado entra en event_outbox en la misma
-- transacción y despierta al worker con pg_notify. El NOTIFY solo lleva el seq: Postgres lo
-- entrega tras el commit y nunca tras un rollback, y su límite de 8.000 bytes no afecta al evento.
CREATE FUNCTION foco_events_to_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.event_outbox (event_id) VALUES (NEW.id);
  PERFORM pg_notify('foco_events', NEW.seq::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_to_outbox
  AFTER INSERT ON events
  FOR EACH ROW EXECUTE FUNCTION foco_events_to_outbox();
--> statement-breakpoint
-- Los eventos son solo de inserción: el historial no se reescribe. Se borran solo en cascada con
-- su workspace (TRD §5).
CREATE FUNCTION foco_events_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'los eventos no se modifican' USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_immutable
  BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION foco_events_immutable();
--> statement-breakpoint
-- Tampoco se borran a mano: solo en cascada al borrar su workspace, cuando ya no existe.
CREATE FUNCTION foco_events_no_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.workspace_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.organization WHERE id = OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'los eventos no se borran' USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_no_delete
  BEFORE DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION foco_events_no_delete();
