// Avatar de una persona: su imagen o sus iniciales (dato, no texto de la interfaz). Decorativo: el
// nombre va siempre al lado.
export function Avatar({
  name,
  image,
  size = "normal",
}: {
  name: string;
  image: string | null;
  /** `small`: 28 px, para las tarjetas. */
  size?: "normal" | "small";
}) {
  const box = size === "small" ? "size-7 text-xs" : "size-10 text-sm";
  if (image !== null) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- imagen de un dominio cualquiera
      <img
        src={image}
        alt=""
        // La foto no se arrastra sola: el gesto mueve la tarjeta que la contiene.
        draggable={false}
        className={`${box} shrink-0 rounded-full object-cover`}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      aria-hidden="true"
      data-user-content
      className={`bg-brand-soft text-on-brand-soft flex ${box} shrink-0 items-center justify-center rounded-full font-bold`}
    >
      {initials}
    </span>
  );
}
