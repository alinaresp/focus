// Cambio de vista del tablero (FLUJO §7): tablero o lista, en la URL. Calendario y gantt, en F4.
import { Columns3, List } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";

const linkClass =
  "inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm hover:bg-muted " +
  "aria-[current=page]:bg-brand-soft aria-[current=page]:text-on-brand-soft " +
  "aria-[current=page]:font-semibold";

export function ViewSwitch({
  href,
  view,
  inBottomNav,
}: {
  href: string;
  view: "board" | "list";
  /** En móvil ya lo ofrece la navegación inferior. */
  inBottomNav: boolean;
}) {
  const t = useTranslations("board");
  return (
    <nav aria-label={t("views")} className={`flex gap-1 ${inBottomNav ? "max-md:hidden" : ""}`}>
      <Link
        href={href}
        prefetch={false}
        className={linkClass}
        aria-current={view === "board" ? "page" : undefined}
      >
        <Columns3 aria-hidden="true" className="size-5" />
        {t("viewBoard")}
      </Link>
      <Link
        href={`${href}?vista=lista`}
        prefetch={false}
        className={linkClass}
        aria-current={view === "list" ? "page" : undefined}
      >
        <List aria-hidden="true" className="size-5" />
        {t("viewList")}
      </Link>
    </nav>
  );
}
