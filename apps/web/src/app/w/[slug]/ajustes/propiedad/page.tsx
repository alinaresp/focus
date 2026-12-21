// Ajustes › Propiedad (FLUJO §5): solo el owner; para el resto, la página no existe (404).
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { loadFromApi } from "../../../../../server/api";
import { settingsFor } from "../../../../../server/workspace-settings";
import { TransferForm } from "./transfer-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("ownership") };
}

export default async function OwnershipPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const settings = await settingsFor(slug);
  if (!settings.allowed.transfer) notFound();
  const people = await loadFromApi((api) => api.people.list({ workspaceId: settings.workspaceId }));
  const admins =
    people.view === "manage"
      ? people.people
          .filter((person) => person.role === "admin")
          .map(({ userId, name, handle }) => ({ userId, name, handle }))
      : [];
  return <TransferForm settings={settings} admins={admins} />;
}
