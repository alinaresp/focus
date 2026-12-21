import { getTranslations } from "next-intl/server";
import Link from "next/link";

// Recurso inexistente o sin acceso: la misma página (FLUJO, regla de acceso de las rutas).
export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("body")}</p>
      <Link
        href="/me"
        className="bg-primary text-on-primary hover:bg-primary-hover inline-flex min-h-12 items-center justify-center rounded-control px-4 font-medium"
      >
        {t("home")}
      </Link>
    </main>
  );
}
