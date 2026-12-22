// Icono de la categoría de una columna (DESIGN-SYSTEM §2): siempre junto a su nombre.
import { Ban, Check, Circle, CircleDot } from "lucide-react";

export function CategoryIcon({ category }: { category: string }) {
  switch (category) {
    case "active":
      return <CircleDot aria-hidden="true" className="text-primary size-4 shrink-0" />;
    case "done":
      return <Check aria-hidden="true" className="text-success-text size-4 shrink-0" />;
    case "closed":
      return <Ban aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />;
    default:
      return <Circle aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />;
  }
}
