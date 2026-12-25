"use client";

// El último recurso: falla el propio marco de las páginas, así que no hay traductor, tema ni estilos
// garantizados. Lo mínimo, con los textos del catálogo y un enlace que vuelve a cargar.
import messages from "../../messages/es.json";
import "./globals.css";

export default function GlobalError() {
  const { title, body, retry } = messages.pageError;
  return (
    <html lang="es">
      <body className="bg-background text-foreground font-sans">
        <title>{title}</title>
        <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-4">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p>{body}</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- una carga entera, a propósito: el marco es lo que falló, y así funciona sin JavaScript */}
          <a href="/" className="text-link inline-flex min-h-12 items-center underline">
            {retry}
          </a>
        </main>
      </body>
    </html>
  );
}
