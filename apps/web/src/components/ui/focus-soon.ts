// Devuelve el foco a un control que aparece al releer los datos: puede tardar unos fotogramas. Solo
// si el foco se perdió con lo que había antes; quien ya está en otro control no lo pierde.
export function focusSoon(id: string, frames = 60): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body) return;
  const control = document.getElementById(id);
  if (control !== null) control.focus();
  else if (frames > 0) requestAnimationFrame(() => focusSoon(id, frames - 1));
}
