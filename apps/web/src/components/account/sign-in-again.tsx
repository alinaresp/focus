"use client";

// Hoja «Vuelve a entrar» (FLUJO, «Estados comunes»): la sesión se cerró con la app abierta. Se entra sin
// salir de la página, así que lo que está a medio escribir sigue donde estaba. Entrar con otra cuenta sí
// la recarga: lo que hay en pantalla es de la anterior.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { useTRPC } from "../api/trpc";
import { useReconnect } from "../realtime/realtime-provider";
import { Button } from "../ui/button";
import { closeModal } from "../ui/exit";
import { sheetClass, useModal } from "../ui/use-modal";
import { onAskSignIn } from "./ask-sign-in";
import { SignInFields } from "./sign-in-fields";

interface Props {
  /** La cuenta con la que se cargó la página. */
  userId: string;
  /** El de la página, si es de alguno. */
  workspaceId: string | null;
}

export function SignInAgain(props: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => onAskSignIn(() => setOpen(true)), []);
  const close = useCallback(() => setOpen(false), []);
  return open ? <Sheet {...props} onClose={close} /> : null;
}

function Sheet({ userId, workspaceId, onClose }: Props & { onClose: () => void }) {
  const t = useTranslations("signInAgain");
  const id = useId();
  const dialog = useModal(onClose);
  // Mientras se entra no se cierra: parecería cancelado, y la sesión cambiaría igual.
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const queryClient = useQueryClient();
  const reconnect = useReconnect();
  const { mutateAsync: setActive } = useMutation(useTRPC().session.setActive.mutationOptions());

  async function resume(signedIn: string | null) {
    if (signedIn !== userId) {
      window.location.reload();
      return;
    }
    // Una sesión nueva empieza sin workspace activo. Si falla, la próxima página lo reintenta.
    if (workspaceId !== null) await setActive({ workspaceId }).catch(() => undefined);
    reconnect();
    void queryClient.invalidateQueries();
    router.refresh();
    closeModal(dialog.current);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-titulo`}
      className={sheetClass}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <div className="flex flex-col gap-4">
        <h2 id={`${id}-titulo`} className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p>{t("body")}</p>
        <SignInFields
          onSignedIn={resume}
          onBusy={setBusy}
          secondary={
            <Button variant="ghost" disabled={busy} onClick={() => closeModal(dialog.current)}>
              {t("notNow")}
            </Button>
          }
        />
      </div>
    </dialog>
  );
}
