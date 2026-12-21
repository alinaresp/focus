import { redirect } from "next/navigation";

// /w/<slug>/ajustes abre su primera sección.
export default async function SettingsIndex({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/w/${encodeURIComponent(slug)}/ajustes/general`);
}
