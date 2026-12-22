// Llamadas del navegador a /api/auth (Better Auth). Devuelven el estado y el código de error, que
// cada formulario traduce con sus mensajes; un fallo de red es el estado 0.
export interface AuthResult {
  status: number;
  code: string | null;
  data: unknown;
}

async function read(response: Response): Promise<AuthResult> {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const code =
    !response.ok && typeof data === "object" && data !== null && "code" in data
      ? String((data as { code: unknown }).code)
      : null;
  return { status: response.status, code, data };
}

export async function authPost(
  path: string,
  body: unknown,
  options: { anonymous?: boolean; headers?: Record<string, string> } = {},
): Promise<AuthResult> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: "POST",
      // Sin cookies cuando la petición no es de la sesión abierta (reenviar el enlace de otra cuenta).
      credentials: options.anonymous === true ? "omit" : "same-origin",
      headers: { ...options.headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return await read(response);
  } catch {
    return { status: 0, code: null, data: null };
  }
}

export async function authGet(path: string, signal?: AbortSignal): Promise<AuthResult> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
    });
    return await read(response);
  } catch {
    return { status: 0, code: null, data: null };
  }
}
