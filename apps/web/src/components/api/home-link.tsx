"use client";

// Enlace a Mis tareas que, si la página está cambiando el workspace activo, espera a que termine:
// si no, /me mostraría el activo anterior (fila 70).
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { waitForActivation } from "./activate-workspace";

export function HomeLink({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & Pick<AnchorHTMLAttributes<HTMLAnchorElement>, "aria-label" | "aria-current" | "title">) {
  const router = useRouter();
  return (
    <Link
      href="/me"
      className={className}
      {...rest}
      onClick={(event) => {
        // Con modificadores (nueva pestaña) o en otro botón, el navegador decide.
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          return;
        }
        event.preventDefault();
        // Si mientras tanto se va a otra página, esa elección manda: no se la saca de ahí.
        const from = window.location.href;
        void waitForActivation().then(() => {
          if (window.location.href === from) router.push("/me");
        });
      }}
    >
      {children}
    </Link>
  );
}
