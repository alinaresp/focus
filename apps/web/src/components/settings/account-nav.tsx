"use client";

// Secciones de los ajustes de la cuenta (FLUJO, mapa de rutas).
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = ["cuenta", "foco", "tokens", "atajos"] as const;

export function AccountNav() {
  const t = useTranslations("accountSettings");
  const pathname = usePathname();
  return (
    <nav aria-label={t("label")} className="border-border border-b">
      <ul className="flex flex-wrap gap-1">
        {SECTIONS.map((section) => {
          const href = `/ajustes/${section}`;
          const current = pathname === href;
          return (
            <li key={section}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-12 items-center px-3 font-semibold md:min-h-11 ${
                  current ? "text-foreground border-primary border-b-2" : "text-link"
                }`}
              >
                {t(section)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
