// Personas en poco sitio (DESIGN-SYSTEM §6 y §9): hasta 3 avatares y «+N», con el nombre de cada una
// para el lector de pantalla y al pasar el puntero.
import { useTranslations } from "next-intl";
import { Avatar } from "../settings/avatar";

export interface StackPerson {
  userId: string;
  name: string;
  image: string | null;
}

const MAX_AVATARS = 3;

export function PeopleStack({ people, label }: { people: readonly StackPerson[]; label: string }) {
  const t = useTranslations("board");
  const shown = people.slice(0, MAX_AVATARS);
  const rest = people.length - shown.length;
  if (shown.length === 0) return null;
  return (
    <ul className="flex -space-x-2" aria-label={label}>
      {shown.map((person) => (
        <li
          key={person.userId}
          className="ring-card rounded-full ring-2"
          title={person.name}
          data-user-content
        >
          <span className="sr-only" data-user-content>
            {person.name}
          </span>
          <Avatar name={person.name} image={person.image} size="small" />
        </li>
      ))}
      {rest > 0 ? (
        <li className="bg-muted text-foreground ring-card flex size-7 items-center justify-center rounded-full text-xs font-bold ring-2">
          <span className="sr-only">{t("moreAssignees", { count: rest })}</span>
          <span aria-hidden="true" data-user-content>{`+${rest}`}</span>
        </li>
      ) : null}
    </ul>
  );
}
