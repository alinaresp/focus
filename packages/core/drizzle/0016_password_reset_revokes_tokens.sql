-- Restablecer la contraseña revoca también los tokens personales (DP-21); cambiarla desde la cuenta,
-- no. Es la función de 0003 con ese caso: quien restablece lo dice con `password_changed_at` = época,
-- que ningún otro camino escribe. Todo ocurre en la escritura de la contraseña: si se deshace, los
-- tokens siguen. El trigger `api_tokens_revoked_notify` (0015) avisa al worker, que cierra sus sockets.
CREATE OR REPLACE FUNCTION public.foco_account_password_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  is_reset boolean := NEW.password_changed_at = 'epoch'::timestamptz;
BEGIN
  IF NEW.password IS DISTINCT FROM OLD.password THEN
    -- Quien cambia la contraseña con la actual (`change-password`) pasa el `password_changed_at` que
    -- leyó al comprobarla. Si no coincide, otro cambio (un restablecimiento) llegó antes: se rechaza.
    IF NOT is_reset
       AND NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at
       AND date_trunc('milliseconds', NEW.password_changed_at)
           IS DISTINCT FROM date_trunc('milliseconds', OLD.password_changed_at) THEN
      RAISE EXCEPTION 'password changed by someone else meanwhile'
        USING ERRCODE = 'serialization_failure';
    END IF;
    NEW.password_changed_at := clock_timestamp();
    -- Primero las sesiones: `createToken` bloquea la suya, así que un alta en curso termina antes (y su
    -- token se ve abajo) o ya no encuentra su sesión.
    DELETE FROM public.session
      WHERE user_id = NEW.user_id AND authenticated_at <= NEW.password_changed_at;
    IF is_reset THEN
      UPDATE public.api_tokens SET revoked_at = clock_timestamp()
        WHERE user_id = NEW.user_id AND revoked_at IS NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
