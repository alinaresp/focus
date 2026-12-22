// Columnas con las que nace un tablero (PRD §7, FLUJO §7): una por categoría, en el orden del
// flujo. Son datos del tablero (se renombran y se borran), no textos de la interfaz.
import type { ColumnCategory } from "./values";

export const DEFAULT_COLUMNS: readonly { name: string; category: ColumnCategory }[] = [
  { name: "Por hacer", category: "not_started" },
  { name: "En progreso", category: "active" },
  { name: "Hecho", category: "done" },
  { name: "Cerrada", category: "closed" },
];
