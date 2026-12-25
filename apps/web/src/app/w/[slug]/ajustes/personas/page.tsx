// Ajustes › Personas (FLUJO §3 y §5): owner y admin gestionan personas e invitaciones; un member ve
// nombre, handle y avatar. Tras crear el workspace, el paso «Invitar personas (ahora o más tarde)».
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { FormMessage } from "../../../../../components/account/account-shell";
import { homePath } from "../../../../../components/shell/paths";
import { buttonClass } from "../../../../../components/ui/button";
import { loadFromApi } from "../../../../../server/api";
import { settingsFor } from "../../../../../server/workspace-settings";
import { PeopleSettings } from "./people-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("people") };
}

export default async function PeoplePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const settings = await settingsFor(slug);
  const people = await loadFromApi((api) => api.people.list({ workspaceId: settings.workspaceId }));
  const created = (await searchParams)["nuevo"] === "1" && settings.allowed.manageMembers;
  const t = await getTranslations("settings");
  return (
    <>
      {created ? (
        <div className="flex flex-col gap-3">
          <FormMessage kind="info">{t("people.created")}</FormMessage>
          <Link href={homePath(settings.slug)} className={buttonClass("secondary", "self-start")}>
            {t("toMyTasks")}
          </Link>
        </div>
      ) : null}
      <PeopleSettings settings={settings} list={people} />
    </>
  );
}
