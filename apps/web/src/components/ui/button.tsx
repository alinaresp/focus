// Botón de DESIGN-SYSTEM §6: alto de 48 px en móvil y 44 px desde tablet (la zona táctil nunca
// baja de 44 px), radio de control, peso 700 y transición de color de 150 ms.
import type { ButtonHTMLAttributes, Ref } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "focus" | "destructive";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  secondary: "border border-input bg-card text-link hover:bg-muted",
  ghost: "text-link hover:bg-muted",
  // Solo «Iniciar foco» y «Reanudar» (DESIGN-SYSTEM §6).
  focus: "bg-focus text-on-focus hover:opacity-90",
  // DESIGN-SYSTEM §6: «Quitar del workspace», «Borrar workspace». Sin color de hover propio.
  destructive: "bg-destructive text-on-destructive hover:opacity-90",
};

/** Clases de botón, también para un enlace que se ve como botón. */
export function buttonClass(variant: ButtonVariant = "primary", extra = ""): string {
  return [
    "inline-flex min-h-12 min-w-11 items-center justify-center gap-2 rounded-control px-4",
    "font-bold md:min-h-11",
    "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:opacity-60",
    VARIANTS[variant],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  variant?: ButtonVariant;
  type?: "button" | "submit";
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      type={type === "submit" ? "submit" : "button"}
      className={buttonClass(variant, className)}
      {...props}
    />
  );
}
