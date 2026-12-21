import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ConfirmEmail } from "./confirm-email";

// Destino del enlace de verificación (TRD D31): abrirlo no cambia nada; verifica el botón.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify");
  return { title: t("title"), robots: { index: false } };
}

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, params] = await Promise.all([getTranslations("verify"), searchParams]);
  const token = typeof params["token"] === "string" ? params["token"] : "";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {token === "" ? (
        <p role="alert" className="text-destructive-text">
          {t("invalid")}
        </p>
      ) : (
        <>
          <p className="text-muted-foreground">{t("intro")}</p>
          <ConfirmEmail token={token} />
        </>
      )}
    </main>
  );
}
