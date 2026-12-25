// `foco workspace list|use`: dónde se crea y qué abarcan los listados (PRD §5.5).
import type { Command } from "commander";
import { loadCredentials, saveCredentials } from "../credentials";
import { CliError, EXIT } from "../errors";
import type { Io } from "../io";
import { workspaceRows } from "../listings";
import { json, table } from "../output";
import { call, connection, openSession, parseKey } from "../session";

const ROLES = {
  owner: "propietario",
  admin: "administrador",
  member: "miembro",
  guest: "invitado",
};

export function workspaceCommands(program: Command, io: Io, asJson: () => boolean): void {
  const workspace = program.command("workspace").description("Tus workspaces");

  workspace
    .command("list")
    .description("Lista tus workspaces; el activo lleva un asterisco")
    .action(async () => {
      const rows = await workspaceRows(await openSession(io));
      if (asJson()) {
        io.out(json(rows));
        return;
      }
      io.out(
        table(
          ["", "CLAVE", "NOMBRE", "ROL"],
          rows.map(({ key, name, role, active }) => [active ? "*" : "", key, name, ROLES[role]]),
        ),
      );
    });

  workspace
    .command("use")
    .description("Elige el workspace activo")
    .argument("<clave>", "clave del workspace, como FOC")
    .action(async (raw: string) => {
      const key = parseKey(raw);
      const saved = await loadCredentials(io);
      if (saved === null) {
        throw new CliError(
          EXIT.unauthenticated,
          "No hay sesión guardada donde apuntarlo. Usa «foco auth login» o la variable FOCO_WORKSPACE.",
          "logged_out",
        );
      }
      // Con la credencial que se cambia, no con la de las variables: puede ser de otra cuenta.
      const target = await connection({ ...io, env: {} });
      await call(
        { io, connection: { ...target, workspace: key } },
        (api) => api.tokens.current.query(),
        { missing: `No existe el workspace ${key} o no tienes acceso.` },
      );
      await saveCredentials(io, { ...saved, workspace: key });
      if (asJson()) io.out(json({ workspace: key }));
      else io.out(`✔ Workspace activo: ${key}\n`);
      if (["FOCO_URL", "FOCO_TOKEN", "FOCO_WORKSPACE"].some((name) => io.env[name]?.trim())) {
        io.err("Aviso: hay variables FOCO_* definidas, y mandan sobre lo guardado.\n");
      }
    });
}
