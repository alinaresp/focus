// El service worker de los avisos de foco: Chrome en Android solo deja mostrar notificaciones desde
// uno. No guarda nada en caché ni intercepta peticiones; al pulsar el aviso, abre Foco.
const SOURCE = `self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window" });
    if (pages.length > 0) await pages[0].focus();
    else await self.clients.openWindow("/foco");
  })());
});
`;

export function GET(): Response {
  return new Response(SOURCE, {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
  });
}
