// La notificación del sistema al terminar una sesión (TRD §4): con lo que cada uno trae, sin empaquetar
// binarios. El título de una tarea lo escribió alguien: viaja como dato (argumento o variable), nunca
// dentro de un programa que se interpreta.

export interface Notice {
  title: string;
  body: string;
  /** Sin sonido. En Linux y macOS el aviso no pide ninguno. */
  silent?: true;
}

export interface NoticeCommand {
  cmd: string[];
  env: Record<string, string>;
}

const OSASCRIPT = [
  "on run argv",
  "display notification (item 2 of argv) with title (item 1 of argv)",
  "end run",
];

const POWERSHELL = `
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$null = $text.Item(0).AppendChild($xml.CreateTextNode($env:FOCO_NOTICE_TITLE))
$null = $text.Item(1).AppendChild($xml.CreateTextNode($env:FOCO_NOTICE_BODY))
if ($env:FOCO_NOTICE_SILENT) {
  $audio = $xml.CreateElement('audio')
  $audio.SetAttribute('silent', 'true')
  $null = $xml.DocumentElement.AppendChild($audio)
}
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

/** El cuerpo de una notificación de Linux admite etiquetas: las del título se ven como texto. */
const withoutMarkup = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Qué se ejecuta en este sistema, o `null` si no hay con qué. */
export function noticeCommand(
  { title, body, silent }: Notice,
  system: {
    platform: string;
    env: Readonly<Record<string, string | undefined>>;
    which: (name: string) => string | null;
  },
): NoticeCommand | null {
  const { platform, which } = system;
  // Lo justo para encontrar la sesión gráfica: el token de FOCO_TOKEN no va a otro programa.
  const env = Object.fromEntries(
    Object.entries(system.env).flatMap(([name, value]) =>
      value === undefined || name.startsWith("FOCO_") ? [] : [[name, value]],
    ),
  );
  const powershell = (): NoticeCommand | null => {
    const path = which("powershell.exe");
    if (path === null) return null;
    const notice: Record<string, string> = {
      FOCO_NOTICE_TITLE: title,
      FOCO_NOTICE_BODY: body,
      ...(silent ? { FOCO_NOTICE_SILENT: "1" } : {}),
    };
    return {
      cmd: [path, "-NoProfile", "-NonInteractive", "-Command", POWERSHELL],
      env: {
        ...env,
        ...notice,
        // Desde WSL, las variables que pasan a Windows se nombran.
        WSLENV: [env["WSLENV"], ...Object.keys(notice)].filter(Boolean).join(":"),
      },
    };
  };
  if (platform === "win32") return powershell();
  if (platform === "darwin") {
    const path = which("osascript");
    if (path === null) return null;
    return { cmd: [path, ...OSASCRIPT.flatMap((line) => ["-e", line]), title, body], env };
  }
  // En WSL el escritorio es el de Windows.
  if (env["WSL_DISTRO_NAME"] !== undefined) {
    const command = powershell();
    if (command !== null) return command;
  }
  const path = which("notify-send");
  if (path === null) return null;
  return { cmd: [path, "--app-name=Foco", "--", title, withoutMarkup(body)], env };
}

/** Avisa si se puede; si no, basta la campana: nunca es un error del comando. */
export async function notify(notice: Notice): Promise<void> {
  const command = noticeCommand(notice, {
    platform: process.platform,
    env: process.env,
    which: Bun.which,
  });
  if (command === null) return;
  try {
    await Bun.spawn(command.cmd, {
      env: command.env,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      timeout: 10_000,
    }).exited;
  } catch {
    // Sin permiso para ejecutarlo o desaparecido entre medias.
  }
}
