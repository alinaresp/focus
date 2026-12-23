"use client";

// Toasts (DESIGN-SYSTEM §6): abajo en móvil, abajo a la derecha en escritorio; duran 5 s y se
// pausan con el puntero encima o con el foco dentro. Una sola región `role="status"` los anuncia, y
// también los avisos que no se ven (el resultado de un movimiento, §7). Con movimiento reducido
// aparecen sin desplazarse.
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addToast } from "./toast-room";

export const TOAST_MS = 5000;
/** Lo que dura `toast-out` en globals.css. */
const EXIT_MS = 200;

export interface ToastInput {
  message: string;
  /** Acción del toast, como «Reintentar» o «Deshacer». */
  action?: { label: string; run: () => void };
}

interface ToastItem extends ToastInput {
  id: number;
  /** Cerrado: ya no se puede usar, y se va. */
  leaving: boolean;
}

interface Toasts {
  toast: (input: ToastInput) => void;
  /** Anuncia un texto en la región de estado sin mostrar un toast. */
  announce: (text: string) => void;
}

const ToastContext = createContext<Toasts | null>(null);

export function useToasts(): Toasts {
  const value = useContext(ToastContext);
  if (value === null) throw new Error("useToasts fuera de ToastProvider");
  return value;
}

function ToastView({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  const t = useTranslations("toast");
  const { leaving } = item;
  const [paused, setPaused] = useState(false);
  const left = useRef(TOAST_MS);
  const box = useRef<HTMLLIElement>(null);
  // Pausa con el puntero encima o con el foco dentro (escuchas directas: el elemento no es un
  // control, solo contiene los botones).
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const pause = () => setPaused(true);
    const resume = () => {
      if (!element.matches(":hover") && !element.contains(document.activeElement)) setPaused(false);
    };
    const events = [
      ["pointerenter", pause],
      ["focusin", pause],
      ["pointerleave", resume],
      ["focusout", () => requestAnimationFrame(resume)],
    ] as const;
    for (const [name, handler] of events) element.addEventListener(name, handler);
    return () => {
      for (const [name, handler] of events) element.removeEventListener(name, handler);
    };
  }, []);
  useEffect(() => {
    if (paused || leaving) return;
    const started = Date.now();
    const timer = setTimeout(onClose, left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [paused, leaving, onClose]);
  return (
    <li
      ref={box}
      inert={leaving}
      className={`border-border bg-card flex items-center gap-2 rounded-control border p-3 ${leaving ? "toast-out" : "toast-in pointer-events-auto"}`}
    >
      <p className="flex-1 text-sm">{item.message}</p>
      {item.action === undefined ? null : (
        <button
          type="button"
          className="min-h-11 rounded-control px-3 text-sm font-bold underline-offset-4 hover:underline"
          onClick={() => {
            item.action!.run();
            onClose();
          }}
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        className="inline-flex size-11 items-center justify-center rounded-control"
        aria-label={t("close")}
        onClick={onClose}
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [spoken, setSpoken] = useState("");
  const next = useRef(0);
  const close = useCallback((id: number) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, leaving: true } : item)),
    );
    setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, EXIT_MS);
  }, []);
  const value = useMemo<Toasts>(
    () => ({
      toast: (input) => {
        next.current += 1;
        const id = next.current;
        setItems((current) => addToast(current, { ...input, id, leaving: false }));
      },
      announce: (text) => {
        // Vaciar antes para que el mismo texto dos veces se vuelva a leer.
        setSpoken("");
        requestAnimationFrame(() => setSpoken(text));
      },
    }),
    [],
  );
  return (
    <ToastContext.Provider value={value}>
      {children}
      <output className="pointer-events-none fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-stretch gap-2 md:right-[calc(1rem+env(safe-area-inset-right))] md:bottom-4 md:left-auto md:w-96">
        <span className="sr-only">{spoken}</span>
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <ToastView key={item.id} item={item} onClose={() => close(item.id)} />
          ))}
        </ul>
      </output>
    </ToastContext.Provider>
  );
}
