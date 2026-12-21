// Campo de DESIGN-SYSTEM §6: etiqueta siempre encima, input de 48 px y 16 px, ayuda y error
// debajo (el error en destructive-text con icono). La ayuda y el error se enlazan con
// aria-describedby para que el lector de pantalla los lea al enfocar.
import { CircleAlert, CircleCheck } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, Ref } from "react";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Estado en vivo («Comprobando…», «Disponible»): se anuncia sin interrumpir. */
  status?: { tone: "neutral" | "success"; text: ReactNode } | undefined;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({
  id,
  label,
  hint,
  error,
  status,
  className = "",
  ...input
}: TextFieldProps) {
  const hintId = `${id}-ayuda`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error ? errorId : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        className="border-input bg-card text-foreground min-h-12 rounded-control border px-3 focus-visible:border-primary aria-invalid:border-destructive"
        {...input}
      />
      {hint === undefined ? null : (
        <p id={hintId} className="text-muted-foreground text-sm">
          {hint}
        </p>
      )}
      {/* Siempre en el árbol: así un cambio de estado se anuncia. */}
      <output
        htmlFor={id}
        className={`flex items-center gap-1 text-sm ${
          status?.tone === "success" ? "text-success-text" : "text-muted-foreground"
        }`}
      >
        {status !== undefined && !error ? (
          <>
            {status.tone === "success" ? (
              <CircleCheck aria-hidden="true" size={16} strokeWidth={2} />
            ) : null}
            {status.text}
          </>
        ) : null}
      </output>
      {/* Siempre en el árbol y anunciado: un error que llega mientras se escribe (el handle en uso)
          se lee sin salir del campo. */}
      <p
        id={errorId}
        aria-live="polite"
        className="text-destructive-text flex items-center gap-1 text-sm"
      >
        {error ? (
          <>
            <CircleAlert aria-hidden="true" size={16} strokeWidth={2} />
            {error}
          </>
        ) : null}
      </p>
    </div>
  );
}
