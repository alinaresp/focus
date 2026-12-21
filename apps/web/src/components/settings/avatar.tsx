// Avatar de una persona: su imagen o sus iniciales (dato, no texto de la interfaz). Decorativo: el
// nombre va siempre al lado.
export function Avatar({ name, image }: { name: string; image: string | null }) {
  if (image !== null) {
    // eslint-disable-next-line @next/next/no-img-element -- imagen de un dominio cualquiera
    return <img src={image} alt="" className="size-10 shrink-0 rounded-full object-cover" />;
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
      className="bg-brand-soft text-on-brand-soft flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
    >
      {initials}
    </span>
  );
}
