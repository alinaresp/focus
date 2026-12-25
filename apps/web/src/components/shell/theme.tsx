"use client";

// El tema (claro, oscuro o el del sistema). El estilo que quita las transiciones al cambiarlo necesita
// el nonce con el que se cargó el documento: al refrescar la página el marco trae otro, y la política
// que rige sigue siendo la primera.
import { ThemeProvider } from "next-themes";
import { type ReactNode, useState } from "react";

export function Theme({ nonce, children }: { nonce: string | null; children: ReactNode }) {
  const [loaded] = useState(nonce);
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...(loaded === null ? {} : { nonce: loaded })}
    >
      {children}
    </ThemeProvider>
  );
}
