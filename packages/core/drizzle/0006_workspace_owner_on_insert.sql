-- Exactamente un owner también al nacer (PRD §6.3, DP-11): un workspace insertado debe tener su
-- membresía owner al confirmar la transacción que lo crea. Junto con `member_owner_required`
-- (0005), ningún workspace confirmado queda sin owner.
CREATE FUNCTION public.foco_organization_owner_required() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.organization WHERE id = NEW.id)
     AND NOT EXISTS (
       SELECT 1 FROM public.member WHERE organization_id = NEW.id AND role = 'owner'
     ) THEN
    RAISE EXCEPTION 'workspace % created without an owner', NEW.id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'organization_owner_required';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER organization_owner_required
  AFTER INSERT ON public.organization
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.foco_organization_owner_required();
