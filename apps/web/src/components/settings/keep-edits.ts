/**
 * Lo que queda en el formulario tras guardar: lo guardado y, en los campos que se tocaron mientras se
 * enviaba, lo escrito después. `edited` si hay alguno: eso sigue sin guardar.
 */
export function keepEdits<T extends Record<string, string>>(
  saved: T,
  sent: T,
  now: T,
): { kept: T; edited: boolean } {
  const later = Object.entries(now).filter(([field, value]) => value !== sent[field]);
  return { kept: { ...saved, ...Object.fromEntries(later) }, edited: later.length > 0 };
}
