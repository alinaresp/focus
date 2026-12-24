// El aviso de que una sesión llegó a cero (PRD §10): un sonido corto y, si se concedió permiso, una
// notificación del navegador. Con varias pestañas abiertas avisa una sola.
/** Quién ha sonado y quién ha notificado por última vez: pueden ser pestañas distintas. */
const CLAIMS = { sound: "foco:sonido", notice: "foco:aviso" } as const;
const WORKER_URL = "/avisos-sw.js";

let audio: AudioContext | null = null;

/** El navegador solo deja sonar tras una pulsación: se prepara al iniciar o reanudar. */
export function prepareSound(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => undefined);
  } catch {
    // Sin audio: quedan la notificación y el aviso en pantalla.
  }
}

/** Si aquí puede sonar: una pestaña en la que nadie ha pulsado nada tiene el sonido bloqueado, y no
 * debe quedarse con el aviso de otra que sí puede. */
async function playable(): Promise<AudioContext | null> {
  if (audio === null && navigator.userActivation?.hasBeenActive === false) return null;
  prepareSound();
  if (audio === null) return null;
  // Bloqueado, `resume` puede no responder nunca.
  await Promise.race([
    audio.resume().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 300)),
  ]);
  return audio.state === "running" ? audio : null;
}

/** Dos notas suaves, sin ningún archivo que descargar. */
function chime(audio: AudioContext): void {
  const start = audio.currentTime;
  for (const [frequency, at] of [
    [660, 0],
    [880, 0.22],
  ] as const) {
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start + at);
    volume.gain.exponentialRampToValueAtTime(0.25, start + at + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.6);
    note.connect(volume).connect(audio.destination);
    note.start(start + at);
    note.stop(start + at + 0.65);
  }
}

/** Si esta pestaña es la primera en avisar de `sessionId`. */
async function claim(key: string, sessionId: string): Promise<boolean> {
  const first = () => {
    try {
      if (localStorage.getItem(key) === sessionId) return false;
      localStorage.setItem(key, sessionId);
    } catch {
      // Sin almacenamiento no se sabe: mejor dos avisos que ninguno.
    }
    return true;
  };
  if (!("locks" in navigator)) return first();
  return navigator.locks.request(key, first);
}

export type NoticePermission = NotificationPermission | "unsupported";

export const noticePermission = (): NoticePermission =>
  typeof Notification === "undefined" ? "unsupported" : Notification.permission;

export async function askForNotices(): Promise<NoticePermission> {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.requestPermission();
}

async function show(sessionId: string, title: string, body: string): Promise<void> {
  const options = { body, tag: sessionId };
  try {
    const shown = new Notification(title, options);
    shown.addEventListener("click", () => {
      window.focus();
      shown.close();
    });
  } catch {
    // Chrome en Android solo las admite desde un service worker.
    if (!("serviceWorker" in navigator)) return;
    await navigator.serviceWorker.register(WORKER_URL);
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(title, options);
  }
}

/** Suena y notifica. La notificación no lleva el título de la tarea: se ve con la pantalla bloqueada. */
export async function alarm(
  sessionId: string,
  notice: { title: string; body: string; sound: boolean },
): Promise<void> {
  const ring = async () => {
    const audio = notice.sound ? await playable() : null;
    if (audio !== null && (await claim(CLAIMS.sound, sessionId))) chime(audio);
  };
  const notify = async () => {
    if (noticePermission() !== "granted" || !(await claim(CLAIMS.notice, sessionId))) return;
    await show(sessionId, notice.title, notice.body);
  };
  // Sin poder sonar o notificar queda el aviso en pantalla.
  await Promise.allSettled([ring(), notify()]);
}
