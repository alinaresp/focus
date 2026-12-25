"use client";

// Una página que no se ha podido abrir: qué pasa, «Reintentar» y la salida a Mis tareas. Va dentro del
// marco de la app cuando lo que falla es solo la página.
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useTransition } from "react";
import { Button, buttonClass } from "../ui/button";
import { pageProblem } from "./page-problem";

export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("pageError");
  const [retrying, startRetry] = useTransition();
  const { busy, code } = pageProblem(error);
  const title = t(busy ? "busyTitle" : "title");
  return (
    <div className="flex max-w-md flex-col gap-4">
      {/* La página que falló quizá no llegó a poner el suyo. */}
      <title>{title}</title>
      <div role="alert" className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-muted-foreground">{t(busy ? "busyBody" : "body")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={retrying} onClick={() => startRetry(retry)}>
          {t(retrying ? "retrying" : "retry")}
        </Button>
        <Link href="/me" className={buttonClass("secondary")}>
          {t("home")}
        </Link>
      </div>
      {code === null ? null : (
        <p className="text-muted-foreground text-sm">{t("code", { code })}</p>
      )}
    </div>
  );
}
