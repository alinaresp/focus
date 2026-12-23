// Devuelve el foco a un control que aparece al releer los datos: puede tardar unos fotogramas. Solo
// si el foco se perdió con lo que había antes; quien ya está en otro control no lo pierde.
export function focusSoon(id: string, frames = 60): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body) return;
  const control = document.getElementById(id);
  if (control !== null) control.focus();
  else if (frames > 0) requestAnimationFrame(() => focusSoon(id, frames - 1));
}

/** Devuelve el foco al control que abrió un diálogo que se está cerrando. Mientras el diálogo siga en
 * pantalla lo de fuera no puede recibirlo, y con la máquina cargada quitarlo tarda más de un
 * fotograma: se prueba hasta que lo recibe. Si el control ya no está, no hace nada. */
export function focusAfterClose(id: string, frames = 60): void {
  requestAnimationFrame(() => {
    const control = document.getElementById(id);
    if (control === null) return;
    control.focus();
    if (document.activeElement !== control && frames > 0) focusAfterClose(id, frames - 1);
  });
}
