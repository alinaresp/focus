// Clave sugerida y slug de un workspace a partir de su nombre. Puras: la disponibilidad la decide
// la base (índices únicos) dentro del caso de uso.

/** Rutas bajo `/w/` que no pueden ser el slug de un workspace (FLUJO, `/w/nuevo`). */
export const RESERVED_SLUGS = new Set(["nuevo"]);
export const SLUG_MAX = 40;

/** Letras A-Z del nombre, sin acentos, separadas por palabra. */
function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((word) => word !== "");
}

/**
 * Claves candidatas por orden de preferencia: iniciales (si hay varias palabras), las primeras
 * letras y, si todas están ocupadas, variantes con una letra más. Todas cumplen `^[A-Z]{2,5}$`.
 */
export function keyCandidates(name: string): string[] {
  const parts = words(name);
  const letters = parts.join("");
  const bases: string[] = [];
  if (parts.length >= 2)
    bases.push(
      parts
        .map((word) => word[0])
        .join("")
        .slice(0, 5),
    );
  for (const size of [3, 2, 4, 5]) if (letters.length >= size) bases.push(letters.slice(0, size));
  if (bases.length === 0) bases.push("WS");
  const valid = [...new Set(bases)].filter((key) => /^[A-Z]{2,5}$/.test(key));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const extended = valid
    .filter((key) => key.length < 5)
    .flatMap((key) => [...alphabet].map((letter) => key + letter));
  return [...new Set([...valid, ...extended])];
}

/** Slug base de un workspace: minúsculas ASCII y guiones, hasta 40 caracteres, nunca reservado ni
 * vacío. */
export function baseSlug(name: string): string {
  const slug = slugOf(name, "workspace");
  return RESERVED_SLUGS.has(slug) ? `${slug}-ws` : slug;
}

/** Minúsculas ASCII y guiones, hasta 40 caracteres; `fallback` si del nombre no queda nada. Sirve
 * también para proyectos y tableros, únicos dentro de su workspace o proyecto. */
export function slugOf(name: string, fallback: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
  return slug === "" ? fallback : slug;
}

/** El primer slug libre: el base o el base con `-2`, `-3`… (acortado para no pasar de 40). */
export function freeSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Prefijo que comparten el slug base y todas sus variantes numeradas que `freeSlug` puede generar
 * (un sufijo acorta el base y puede quitarle un guion final): para buscar las ocupadas de una vez.
 */
export function slugPrefix(base: string): string {
  return base.slice(0, SLUG_MAX - 10).replace(/-+$/g, "");
}
