// Marco de las pantallas de cuenta (registro, entrada, verificación): una columna centrada de
// hasta 448 px, con márgenes de 16 px en móvil (DESIGN-SYSTEM §5).
import type { ReactNode, Ref } from "react";

export function AccountShell({
  title,
  titleRef,
  children,
}: {
  title: ReactNode;
  /** Para llevar el foco al título cuando la pantalla cambia sin navegar (alta enviada). */
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-4">
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="text-2xl font-semibold wrap-anywhere focus:outline-none"
      >
        {title}
      </h1>
      {children}
    </main>
  );
}

/** Aviso de un formulario: error (role=alert) o confirmación neutra. */
export function FormMessage({
  kind,
  id,
  children,
}: {
  kind: "error" | "info";
  /** Para describir con su texto otro elemento (`aria-describedby`): va en un elemento sin rol,
   * porque el texto de un `output` o de un `alert` no siempre se toma como descripción. */
  id?: string;
  children: ReactNode;
}) {
  const text = id === undefined ? children : <span id={id}>{children}</span>;
  return kind === "error" ? (
    <p role="alert" className="bg-destructive-soft text-on-destructive-soft rounded-control p-3">
      {text}
    </p>
  ) : (
    <output className="bg-brand-soft text-on-brand-soft block rounded-control p-3">{text}</output>
  );
}
