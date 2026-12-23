"use client";

// Títulos de los apartados de una tarea: van justo por debajo del título de la tarea, que es de nivel 1
// en su página y de nivel 2 en el panel. Sin saltos, quien navega por títulos no se pierde.
import { createContext, type ReactNode, useContext } from "react";

const TaskHeading = createContext<"h1" | "h2">("h2");
export const TaskHeadingProvider = TaskHeading.Provider;

/** El nivel del título de un apartado. */
export function useSectionLevel(): 2 | 3 {
  return useContext(TaskHeading) === "h1" ? 2 : 3;
}

export function SectionHeading({
  nested = false,
  className = "",
  children,
}: {
  /** Dentro de otro apartado. */
  nested?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const level = useSectionLevel() + (nested ? 1 : 0);
  const Tag = `h${level}` as "h2" | "h3" | "h4";
  return <Tag className={`font-semibold ${className}`}>{children}</Tag>;
}
