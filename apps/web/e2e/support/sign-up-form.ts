// Rellena /registro como una persona: nombre, handle (si se da; si no, el sugerido), email y
// contraseña, y devuelve la respuesta del alta tal como llegó al navegador.
import type { Page, Response } from "@playwright/test";
import { E2E_PASSWORD } from "./env";

export async function signUpWithForm(
  page: Page,
  fields: { name: string; email: string; handle?: string; password?: string },
): Promise<Response> {
  await page.goto("/registro");
  await page.getByLabel("Nombre").fill(fields.name);
  if (fields.handle !== undefined) await page.getByLabel("Handle").fill(fields.handle);
  await page.getByLabel("Email").fill(fields.email);
  await page.getByLabel("Contraseña").fill(fields.password ?? E2E_PASSWORD);
  const response = page.waitForResponse((r) => r.url().endsWith("/api/auth/sign-up/email"));
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  return response;
}
