"use client";

// Quién más está viendo un tablero o una tarea (DESIGN-SYSTEM §9): hasta 3 avatares y «+N», con su
// sitio reservado para que nada se mueva al llegar. Las entradas y salidas se juntan en un solo
// anuncio, no uno por persona; quien ya estaba al abrir no se anuncia: está en la lista.
import type { ChannelName, PresentPerson } from "@foco/core/realtime-protocol";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { PeopleStack } from "../ui/people-stack";
import { usePresence } from "./realtime-provider";

/** Espera antes de anunciar: quien recarga la página sale y vuelve a entrar en este tiempo. */
const ANNOUNCE_MS = 2_000;
/** A partir de aquí se dice cuántas personas, no sus nombres. */
const MAX_NAMES = 3;

const names = new Intl.ListFormat("es", { type: "conjunction" });

interface Change {
  joined: PresentPerson[];
  left: PresentPerson[];
}

function useChanges(users: PresentPerson[] | null): Change | null {
  const said = useRef<PresentPerson[] | null>(null);
  const now = useRef(users);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [change, setChange] = useState<Change | null>(null);
  useEffect(() => {
    now.current = users;
    if (users === null) return;
    if (said.current === null) said.current = users;
    // Un plazo por tanda, que los cambios siguientes no alargan: con mucho movimiento también avisa.
    else
      timer.current ??= setTimeout(() => {
        timer.current = undefined;
        const [before, after] = [said.current, now.current];
        // Se cortó la conexión: no se sabe quién hay, así que nadie ha salido.
        if (before === null || after === null) return;
        const without = (list: PresentPerson[], other: PresentPerson[]) =>
          list.filter((person) => !other.some((o) => o.userId === person.userId));
        const next = { joined: without(after, before), left: without(before, after) };
        said.current = after;
        if (next.joined.length + next.left.length > 0) setChange(next);
      }, ANNOUNCE_MS);
  }, [users]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
  return change;
}

export function Presence({ channel }: { channel: ChannelName }) {
  const t = useTranslations("presence");
  const users = usePresence(channel);
  const change = useChanges(users);
  const line = (kind: "joined" | "left") => {
    const people = change?.[kind] ?? [];
    if (people.length === 0) return null;
    if (people.length > MAX_NAMES) return <span>{t(`${kind}Many`, { count: people.length })}</span>;
    return (
      <span>
        {t(kind)} <span data-user-content>{names.format(people.map((person) => person.name))}</span>
      </span>
    );
  };
  return (
    <div className="flex h-7 min-w-28 shrink-0 justify-end">
      <PeopleStack people={users ?? []} label={t("label")} />
      <output className="sr-only">
        {line("joined")} {line("left")}
      </output>
    </div>
  );
}
