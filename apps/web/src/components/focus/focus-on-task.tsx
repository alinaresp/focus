"use client";

// Foco desde la tarea abierta (FLUJO §9 y §12): iniciarlo ligado a ella, o ver que ya está en marcha.
import { Timer } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { FormMessage } from "../account/account-shell";
import { Button } from "../ui/button";
import { FocusChip, useFocusOn } from "./focus-chip";
import { type FocusProblem, useFocus, useFocusProblem } from "./focus-provider";

const linkClass = "text-link inline-flex min-h-11 items-center text-sm font-semibold underline";

/** `archived`: en un proyecto archivado no se empieza nada; una sesión que ya estuviera, se ve. */
export function FocusOnTask({ taskId, archived }: { taskId: string; archived: boolean }) {
  const t = useTranslations("focus");
  const problemText = useFocusProblem();
  const focus = useFocus();
  const here = useFocusOn(taskId);
  const [problem, setProblem] = useState<FocusProblem | null>(null);
  if (focus === null || focus.state === null) return <div className="min-h-12 md:min-h-11" />;
  if (focus.state.session !== null) {
    return (
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 md:min-h-11">
        {here === null ? null : <FocusChip state={here} />}
        <Link href="/foco" className={linkClass}>
          {t(here === null ? "otherActive" : "open")}
        </Link>
      </div>
    );
  }
  if (archived) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="focus"
        aria-disabled={focus.busy}
        onClick={() => {
          if (focus.busy) return;
          setProblem(null);
          void focus.start({ kind: "focus", taskId }).then(setProblem);
        }}
      >
        <Timer aria-hidden="true" className="size-5" />
        {t("startFocus")}
      </Button>
      {problem === null ? null : <FormMessage kind="error">{problemText(problem)}</FormMessage>}
    </div>
  );
}
