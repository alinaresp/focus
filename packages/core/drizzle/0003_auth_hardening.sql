-- Los emails pasan a minúsculas antes de exigirlo. Si dos cuentas solo se distinguen por mayúsculas,
-- el UPDATE de "user" falla por la unicidad y la migración se detiene: hay que resolverlo a mano.
UPDATE "invitation" SET "email" = lower("email") WHERE "email" <> lower("email");--> statement-breakpoint
UPDATE "user" SET "email" = lower("email") WHERE "email" <> lower("email");--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "signup_proof_hash" text;--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "password_changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "authenticated_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_email_lowercase" CHECK ("invitation"."email" = lower("invitation"."email"));--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_email_lowercase" CHECK ("user"."email" = lower("user"."email"));--> statement-breakpoint
-- Cambiar la contraseña cierra las sesiones autenticadas antes (PRD §6.1), también las que un inicio
-- de sesión con la contraseña antigua cree mientras tanto: la fila de la credencial serializa ambos.
CREATE FUNCTION public.foco_account_password_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.password IS DISTINCT FROM OLD.password THEN
    -- Quien cambia la contraseña con la actual (`change-password`) pasa el `password_changed_at` que
    -- leyó al comprobarla. Si no coincide, otro cambio (un restablecimiento) llegó antes: se rechaza.
    IF NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at
       AND date_trunc('milliseconds', NEW.password_changed_at)
           IS DISTINCT FROM date_trunc('milliseconds', OLD.password_changed_at) THEN
      RAISE EXCEPTION 'password changed by someone else meanwhile'
        USING ERRCODE = 'serialization_failure';
    END IF;
    NEW.password_changed_at := clock_timestamp();
    DELETE FROM public.session
      WHERE user_id = NEW.user_id AND authenticated_at <= NEW.password_changed_at;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER account_password_changed BEFORE UPDATE OF password ON public.account
  FOR EACH ROW EXECUTE FUNCTION public.foco_account_password_changed();--> statement-breakpoint
-- Una sesión autenticada antes del último cambio de contraseña no nace. FOR SHARE espera a que un
-- cambio en curso termine y lee su resultado.
CREATE FUNCTION public.foco_session_after_password_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed timestamptz;
BEGIN
  SELECT password_changed_at INTO changed FROM public.account
    WHERE user_id = NEW.user_id AND provider_id = 'credential'
    FOR SHARE;
  IF changed IS NOT NULL AND NEW.authenticated_at < changed THEN
    RAISE EXCEPTION 'session authenticated before the last password change'
      USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER session_after_password_change BEFORE INSERT ON public.session
  FOR EACH ROW EXECUTE FUNCTION public.foco_session_after_password_change();
