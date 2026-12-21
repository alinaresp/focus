import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { server } from "../../../server/services";

// Buzón local (TRD D32): los emails que fuera de producción se guardan en vez de enviarse. Con
// FOCO_ENV=production no existe. Lo que viene del email (destinatario, asunto, cuerpo) son datos.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("devMailbox");
  return { title: t("title"), robots: { index: false } };
}

export default async function DevMailboxPage() {
  const { mailbox } = server();
  if (mailbox === null) notFound();
  const [t, format, mails] = await Promise.all([
    getTranslations("devMailbox"),
    getFormatter(),
    mailbox.list({ limit: 50 }),
  ]);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </header>
      {mails.length === 0 ? (
        <p>{t("empty")}</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {mails.map((mail) => (
            <li
              key={mail.id}
              className="bg-card border-border flex flex-col gap-2 rounded-surface border p-3"
            >
              <h2 className="text-lg font-semibold" data-user-content>
                {mail.subject}
              </h2>
              <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-2 text-sm">
                <dt>{t("to")}</dt>
                <dd data-user-content data-testid="mail-to">
                  {mail.to}
                </dd>
                <dt>{t("date")}</dt>
                <dd data-user-content>
                  {format.dateTime(new Date(mail.createdAt), {
                    dateStyle: "short",
                    timeStyle: "medium",
                  })}
                </dd>
              </dl>
              {/* Sin scripts ni mismo origen; sus enlaces (target="_blank") abren pestaña nueva. */}
              <iframe
                title={t("preview")}
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                srcDoc={mail.html}
                className="border-border bg-card h-96 w-full rounded-control border"
              />
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
