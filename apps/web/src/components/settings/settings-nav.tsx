"use client";

// Pestañas de los ajustes del workspace (FLUJO §5). «Propiedad» solo para el owner.
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SettingsNav({ slug, ownership }: { slug: string; ownership: boolean }) {
  const t = useTranslations("settings.nav");
  const pathname = usePathname();
  const base = `/w/${encodeURIComponent(slug)}/ajustes`;
  const tabs = [
    { href: `${base}/general`, label: t("general") },
    { href: `${base}/personas`, label: t("people") },
    ...(ownership ? [{ href: `${base}/propiedad`, label: t("ownership") }] : []),
  ];
  return (
    <nav aria-label={t("label")} className="border-border border-b">
      <ul className="flex flex-wrap gap-1">
        {tabs.map((tab) => {
          const current = pathname === tab.href;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-12 items-center px-3 font-semibold md:min-h-11 ${
                  current ? "text-foreground border-primary border-b-2" : "text-link"
                }`}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
