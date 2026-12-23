// adv.malformed-url-not-found: una ruta mal codificada es la 404 de siempre, con sesión o sin ella. Con
// una cookie cualquiera basta: la 404 sale antes de mirar si vale.
import { expect, test } from "./support/test";

for (const [who, headers] of [
  ["sin sesión", {}],
  ["con cookie de sesión", { cookie: "better-auth.session_token=x.y" }],
] as const) {
  for (const path of ["/t/%E0%A4%A", "/w/%FF/ajustes", "/invitacion/%"]) {
    test(`adv.malformed-url-not-found › ${path} ${who}`, async ({ request }) => {
      const response = await request.get(path, { headers, maxRedirects: 0 });
      expect(response.status()).toBe(404);
      expect(await response.text()).toContain("No encontramos esto");
    });
  }
}
