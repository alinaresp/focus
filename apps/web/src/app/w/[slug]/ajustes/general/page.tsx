// Ajustes › General (FLUJO §5): nombre, clave y dirección; borrar, solo el owner.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { server } from "../../../../../server/services";
import { settingsFor } from "../../../../../server/workspace-settings";
import { GeneralSettings } from "./general-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("general") };
}

export default async function GeneralPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const settings = await settingsFor(slug);
  return <GeneralSettings settings={settings} host={new URL(server().env.APP_URL).host} />;
}
