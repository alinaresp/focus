-- Exactamente un owner por workspace (PRD §6.3, DP-11). El índice `member_single_owner` impide dos;
-- este trigger diferido impide cero: al confirmar una transacción que cambió o borró membresías,
-- cada workspace afectado que sigue existiendo debe tener su owner. Diferido para que una
-- transferencia (owner → admin y admin → owner) pase por un instante sin owner dentro de la
-- transacción. Borrar el workspace entero (cascada) no lo dispara: el workspace ya no existe.
CREATE FUNCTION public.foco_member_owner_required() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.organization WHERE id = OLD.organization_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.member
       WHERE organization_id = OLD.organization_id AND role = 'owner'
     ) THEN
    RAISE EXCEPTION 'workspace % would be left without an owner', OLD.organization_id
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'member_owner_required';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER member_owner_required
  AFTER UPDATE OF role, organization_id OR DELETE ON public.member
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (OLD.role = 'owner')
  EXECUTE FUNCTION public.foco_member_owner_required();
