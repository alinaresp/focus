// Compartido conmigo (FLUJO, mapa de rutas): el inicio de un guest. Antes de F3, vacía. Va dentro del
// marco de la app, así que siempre hay cómo cambiar de workspace o cerrar la sesión.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountFrame, accountHome } from "../../components/shell/account-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shared");
  return { title: t("title") };
}

export default async function SharedPage() {
  // Sin sesión, a entrar y volver aquí.
  const { slug } = await accountHome();
  const t = await getTranslations("shared");
  return (
    <AccountFrame slug={slug}>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("empty")}</p>
    </AccountFrame>
  );
}
