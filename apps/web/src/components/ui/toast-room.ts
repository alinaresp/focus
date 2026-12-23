/** Caben tres avisos a la vez. */
const MAX = 3;

/** Añade un aviso; si no cabe, quita el más antiguo. Los que ya se van no ocupan sitio. */
export function addToast<T extends { leaving: boolean }>(current: readonly T[], next: T): T[] {
  const live = current.filter((item) => !item.leaving);
  const evicted = live.slice(0, Math.max(0, live.length - (MAX - 1)));
  return [...current.filter((item) => !evicted.includes(item)), next];
}
