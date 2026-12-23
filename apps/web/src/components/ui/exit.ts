// La salida de un diálogo (DESIGN-SYSTEM §8). Al cerrarse, el de verdad desaparece en el acto, con su
// foco y sus avisos; lo que se ve salir es una copia sin vida: no recibe foco ni pulsaciones, los
// lectores no la leen y se quita al terminar. La animación está en globals.css.

/** Prepara la salida de un diálogo abierto, tal como se ve ahora. Devuelve cómo mostrarla. */
export function prepareExit(element: HTMLDialogElement): () => void {
  const { left, top, width, height } = element.getBoundingClientRect();
  // Sin capa superior para la copia (Safari anterior a la 17), se cierra sin más.
  if (width === 0 || !("showPopover" in element)) return () => {};
  const layer = document.createElement("div");
  layer.dataset["exit"] = "";
  layer.popover = "manual";
  layer.inert = true;
  layer.ariaHidden = "true";
  // Cerrado mientras aún entraba: sale desde donde iba, sin dar un fogonazo.
  layer.style.opacity = getComputedStyle(element).opacity;
  const shade = document.createElement("div");
  shade.className = "bg-overlay";
  const copy = document.createElement("div");
  copy.className = element.className;
  for (const [name, value] of Object.entries(element.dataset)) copy.dataset[name] = value;
  Object.assign(copy.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  const content = element.cloneNode(true) as HTMLElement;
  // Clonar no copia lo elegido en un desplegable.
  const selects = element.querySelectorAll("select");
  content.querySelectorAll("select").forEach((select, index) => {
    select.selectedIndex = selects[index]!.selectedIndex;
  });
  for (const node of content.querySelectorAll("[id]")) node.removeAttribute("id");
  copy.append(...content.childNodes);
  layer.append(shade, copy);
  const { scrollTop } = element;
  return () => {
    document.body.append(layer);
    // En la capa superior, como el diálogo.
    layer.showPopover();
    copy.scrollTop = scrollTop;
    const running = layer.getAnimations({ subtree: true }).map((animation) => animation.finished);
    void Promise.allSettled(running).then(() => layer.remove());
  };
}

/** Cierra un diálogo abierto con su salida. */
export function closeModal(element: HTMLDialogElement | null): void {
  if (element === null || !element.open) return;
  const show = prepareExit(element);
  element.close();
  show();
}
