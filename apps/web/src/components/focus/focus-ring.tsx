// El anillo del contador (DESIGN-SYSTEM §8): se vacía con el tiempo y se repinta una vez por segundo,
// sin transiciones. Con movimiento reducido solo quedan los números.
const RADIUS = 92;
const LENGTH = 2 * Math.PI * RADIUS;

export function FocusRing({ left, kind }: { left: number; kind: "focus" | "break" }) {
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      className="absolute inset-0 size-full -rotate-90 motion-reduce:hidden"
      fill="none"
      strokeWidth="10"
    >
      <circle
        cx="100"
        cy="100"
        r={RADIUS}
        className={kind === "focus" ? "stroke-focus-soft" : "stroke-brand-soft"}
      />
      <circle
        cx="100"
        cy="100"
        r={RADIUS}
        strokeLinecap="round"
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - left)}
        className={left === 0 ? "hidden" : kind === "focus" ? "stroke-focus" : "stroke-primary"}
      />
    </svg>
  );
}
