-- Aviso de revocación (TRD §8, D39): borrar una sesión (cerrar sesión, revocarla, el cambio de
-- contraseña, la caducidad que Better Auth limpia) avisa al worker con su id, que cierra sus sockets
-- con 4001. Es un trigger y no una llamada en un caso de uso porque las revocaciones de sesión son
-- rutas de Better Auth, no casos de uso de Foco: solo así se ven todas. Como todo NOTIFY, sale tras
-- el commit y nunca tras un rollback; si se pierde, el barrido del worker cierra igual (≤ 30 s).
CREATE FUNCTION foco_session_revoked_notify() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('foco_credentials', OLD.id::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER session_revoked_notify
  AFTER DELETE ON session
  FOR EACH ROW EXECUTE FUNCTION foco_session_revoked_notify();
