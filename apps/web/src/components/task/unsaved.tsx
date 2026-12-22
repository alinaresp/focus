"use client";

// Lo escrito y sin guardar en los formularios de la tarea. Cada uno avisa con `useUnsaved`; mientras
// haya algo, salir (cerrar el panel, seguir un enlace de la app o «Atrás») pregunta antes con
// `UnsavedNotice`, y al descargar la página pregunta el navegador.
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { FormMessage } from "../account/account-shell";
import { Button } from "../ui/button";

type Go = () => void;

interface Unsaved {
  report: (form: string, dirty: boolean) => void;
  /** Hace `go` si no hay nada sin guardar; si lo hay, pregunta antes. */
  leave: (go: Go) => void;
  asking: boolean;
  answer: (discard: boolean) => void;
}

const UnsavedContext = createContext<Unsaved | null>(null);

function useUnsavedContext(): Unsaved {
  const value = useContext(UnsavedContext);
  if (value === null) throw new Error("falta UnsavedProvider");
  return value;
}

export function UnsavedProvider({ children }: { children: ReactNode }) {
  const forms = useRef(new Set<string>());
  const [any, setAny] = useState(false);
  const [asked, setAsked] = useState<{ go: Go } | null>(null);
  const report = useCallback((form: string, dirty: boolean) => {
    if (dirty) forms.current.add(form);
    else forms.current.delete(form);
    setAny(forms.current.size > 0);
    if (forms.current.size === 0) setAsked(null);
  }, []);
  const leave = useCallback((go: Go) => {
    if (forms.current.size > 0) setAsked({ go });
    else go();
  }, []);

  useEffect(() => {
    if (!any) return;
    let discarding = false;
    // En captura: antes que el enlace de Next, esté en la tarea o en la barra lateral.
    const clicked = (event: MouseEvent) => {
      if (
        discarding ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (link === null || link.target === "_blank" || link.origin !== window.location.origin) {
        return;
      }
      // Un ancla de la misma página (una nota al pie) no sale de ella.
      if (link.hash !== "" && link.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      // Al confirmar se repite el clic: cada enlace navega a su manera («Mis tareas» espera a que
      // cambie el workspace activo; en el panel se sustituye la entrada del historial).
      leave(() => {
        discarding = true;
        link.click();
      });
    };
    document.addEventListener("click", clicked, true);
    // «Atrás» y «Adelante», donde el navegador deja evitarlos (Navigation API).
    const navigation = "navigation" in window ? window.navigation : undefined;
    const traversed = (event: NavigateEvent) => {
      if (discarding || event.navigationType !== "traverse" || !event.cancelable) return;
      event.preventDefault();
      const { key } = event.destination;
      leave(() => {
        discarding = true;
        navigation?.traverseTo(key);
      });
    };
    navigation?.addEventListener("navigate", traversed);
    const unloading = (event: BeforeUnloadEvent) => {
      if (!discarding) event.preventDefault();
    };
    window.addEventListener("beforeunload", unloading);
    return () => {
      document.removeEventListener("click", clicked, true);
      navigation?.removeEventListener("navigate", traversed);
      window.removeEventListener("beforeunload", unloading);
    };
  }, [any, leave]);

  const value = useMemo<Unsaved>(
    () => ({
      report,
      leave,
      asking: asked !== null,
      answer: (discard) => {
        setAsked(null);
        if (discard) asked?.go();
      },
    }),
    [asked, leave, report],
  );
  return <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>;
}

export function useUnsaved(dirty: boolean): void {
  const id = useId();
  const { report } = useUnsavedContext();
  useEffect(() => {
    if (!dirty) return;
    report(id, true);
    return () => report(id, false);
  }, [dirty, id, report]);
}

export function useLeave(): (go: Go) => void {
  return useUnsavedContext().leave;
}

/** La pregunta, a la vista por encima de la tarea; el foco va a lo que no pierde nada. */
export function UnsavedNotice() {
  const t = useTranslations("task");
  const { asking, answer } = useUnsavedContext();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  if (!asking) return null;
  return (
    <div className="bg-card border-border sticky top-0 z-20 flex flex-col gap-2 rounded-surface border p-2">
      <FormMessage kind="error">{t("unsaved")}</FormMessage>
      <div className="flex flex-wrap gap-2">
        <Button ref={keep} variant="secondary" onClick={() => answer(false)}>
          {t("keepEditing")}
        </Button>
        <Button variant="destructive" onClick={() => answer(true)}>
          {t("discardAndLeave")}
        </Button>
      </div>
    </div>
  );
}

/** Escape dentro del formulario es del formulario: no cierra el panel que lo contiene. */
export function useFormEscape(form: RefObject<HTMLFormElement | null>, onEscape: () => void) {
  const handler = useRef(onEscape);
  useEffect(() => {
    handler.current = onEscape;
  });
  useEffect(() => {
    const element = form.current;
    if (element === null) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      handler.current();
    };
    element.addEventListener("keydown", listener);
    return () => element.removeEventListener("keydown", listener);
  }, [form]);
}
