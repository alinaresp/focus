// Atajos de teclado (FLUJO, mapa de rutas; DESIGN-SYSTEM §7): activar o desactivar los de una tecla
// y elegir la de «Mover a» (WCAG 2.1.4). Son del dispositivo: la página solo exige sesión y, con
// workspace, va dentro del marco de la app.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountNav } from "../../../components/settings/account-nav";
import { ShortcutSettings } from "../../../components/settings/shortcut-settings";
import { AccountFrame, accountHome } from "../../../components/shell/account-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shortcuts");
  return { title: t("title") };
}

export default async function ShortcutsPage() {
  const { slug } = await accountHome();
  const t = await getTranslations("shortcuts");
  return (
    <AccountFrame slug={slug}>
      <AccountNav />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <ShortcutSettings />
    </AccountFrame>
  );
}
