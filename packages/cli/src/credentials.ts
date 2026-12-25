// La credencial guardada (TRD §10): un JSON con permisos 0600 en la configuración del sistema.
// adv.cli.config-world-readable: si otros usuarios del equipo pueden leerlo, se corrige y se avisa; si
// no se puede corregir, no se usa.
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CliError, EXIT } from "./errors";
import type { Io } from "./io";

const saved = z.object({
  url: z.string(),
  token: z.string(),
  workspace: z.string().nullable(),
});
export type Credentials = z.infer<typeof saved>;

export const credentialsPath = (io: Io): string => join(io.configDir, "credentials.json");

const missing = (error: unknown) => (error as { code?: string }).code === "ENOENT";
/** Windows no tiene estos permisos: allí la carpeta ya es solo de la cuenta. */
const hasModes = process.platform !== "win32";

export async function loadCredentials(io: Io): Promise<Credentials | null> {
  const path = credentialsPath(io);
  let raw: string;
  try {
    if (hasModes && ((await stat(path)).mode & 0o077) !== 0) {
      try {
        await chmod(path, 0o600);
      } catch {
        throw new CliError(
          EXIT.usage,
          `Otros usuarios del equipo pueden leer ${path} y no se ha podido corregir. Cambia sus permisos a 0600.`,
          "credentials_exposed",
        );
      }
      io.err(
        `Aviso: otros usuarios del equipo podían leer ${path}. Ya no; si no estás solo en él, revoca el token y crea otro.\n`,
      );
    }
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (missing(error)) return null;
    if (error instanceof CliError) throw error;
    throw new CliError(EXIT.usage, `No se ha podido leer ${path}.`, "credentials_unreadable");
  }
  try {
    return saved.parse(JSON.parse(raw));
  } catch {
    throw new CliError(
      EXIT.usage,
      `${path} no se entiende. Entra otra vez con «foco auth login».`,
      "credentials_broken",
    );
  }
}

/** Escribe otro archivo, ya privado, y lo pone en su sitio: nunca hay uno a medias ni legible. */
export async function saveCredentials(io: Io, credentials: Credentials): Promise<void> {
  const path = credentialsPath(io);
  const draft = `${path}.${crypto.randomUUID()}`;
  await mkdir(io.configDir, { recursive: true, mode: 0o700 });
  try {
    const file = await open(draft, "wx", 0o600);
    try {
      await file.writeFile(`${JSON.stringify(credentials, null, 2)}\n`);
    } finally {
      await file.close();
    }
    await rename(draft, path);
  } catch {
    await rm(draft, { force: true });
    throw new CliError(EXIT.usage, `No se ha podido guardar ${path}.`, "credentials_unwritable");
  }
}

/** `false` si no había ninguna. */
export async function forgetCredentials(io: Io): Promise<boolean> {
  try {
    await rm(credentialsPath(io));
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}
