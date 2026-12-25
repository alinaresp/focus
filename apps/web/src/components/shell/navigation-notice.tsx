"use client";

// «Cargando…» cuando la página siguiente tarda (FLUJO, estados comunes). La actual sigue a la vista:
// un esqueleto mientras tanto obligaría a contestar 200 antes de saber si la página existe.
import { useTranslations } from "next-intl";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { onNavigation } from "./navigation";

/** Por debajo de esto, avisar solo distrae. */
const SLOW_MS = 300;

export function NavigationNotice() {
  const t = useTranslations("navigation");
  const here = `${usePathname()}?${useSearchParams()}`;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onNavigation((to) => {
      clearTimeout(timer);
      const target = new URL(to, window.location.href);
      const { pathname, search } = window.location;
      // A la misma página (un ancla, volver a pulsar su enlace) no hay nada que esperar.
      if (target.pathname === pathname && target.search === search) setSlow(false);
      else timer = setTimeout(() => setSlow(true), SLOW_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
      // Ha llegado otra página, o esta se va.
      setSlow(false);
    };
  }, [here]);
  return (
    <output className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 flex justify-center">
      {slow ? (
        <span className="appear bg-brand-soft text-on-brand-soft mt-1 rounded-control px-3 py-1 text-sm font-semibold">
          {t("loading")}
        </span>
      ) : null}
    </output>
  );
}
