"use client";

// Mis tareas de un workspace recién creado (FLUJO §6): aún no hay ningún proyecto, y sin uno no puede
// haber tareas. Se crea aquí mismo, sin buscar el «+» de la barra lateral, que en un teléfono está
// plegada.
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useHydrated } from "../account/use-hydrated";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { leavesPage, onNavigation } from "../shell/navigation";
import { homePath, projectPath } from "../shell/paths";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";

export function FirstProject({ workspaceId, slug }: { workspaceId: string; slug: string }) {
  const t = useTranslations("myTasks");
  const trpc = useTRPC();
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<"nameInvalid" | "createFailed" | null>(null);
  const create = useMutation(trpc.projects.create.mutationOptions());

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Creado, se está yendo a su página: otra pulsación crearía el segundo.
    if (create.isPending || create.isSuccess) return;
    setProblem(null);
    // Si entretanto pide otra página, va a esa, aunque aún no haya llegado. Esta puede no decir en su
    // dirección de qué workspace es; los enlaces a ella, sí.
    const from = window.location.href;
    const same = [from, new URL(homePath(slug), from).href];
    let elsewhere = false;
    const stopListening = onNavigation((to) => {
      elsewhere = same.every((page) => leavesPage(to, page));
    });
    try {
      // Esperado aquí y no con `onSuccess`: si el aviso en tiempo real llega antes que la respuesta, la
      // página ya no enseña este formulario y nadie iría al proyecto.
      const made = await create.mutateAsync({ workspaceId, name });
      if (!elsewhere) router.push(projectPath(slug, made.slug));
      // La barra lateral lo enseña.
      router.refresh();
    } catch (error) {
      setProblem(apiError(error).reason === "name_invalid" ? "nameInvalid" : "createFailed");
      document.getElementById(id)?.focus();
    } finally {
      stopListening();
    }
  }

  const busy = create.isPending || create.isSuccess;
  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      aria-labelledby={`${id}-titulo`}
      className="flex max-w-md flex-col gap-4"
    >
      <h2 id={`${id}-titulo`} className="text-lg font-semibold">
        {t("firstTitle")}
      </h2>
      <p className="text-muted-foreground">{t("firstIntro")}</p>
      <TextField
        id={id}
        label={t("projectName")}
        autoComplete="off"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setProblem(null);
        }}
        error={problem === "nameInvalid" ? t("nameInvalid") : undefined}
      />
      {problem === "createFailed" ? (
        <FormMessage kind="error">{t("createFailed")}</FormMessage>
      ) : null}
      <Button type="submit" className="self-start" disabled={!hydrated} aria-disabled={busy}>
        {t(busy ? "creating" : "createProject")}
      </Button>
    </form>
  );
}
