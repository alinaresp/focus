// Un corte de red silencioso, para los tests de las conexiones a Postgres.

/** Proxy hacia el Postgres de compose que puede congelar las conexiones ya abiertas: lo que
 * envían deja de llegar a la base, pero el socket sigue abierto. Las nuevas pasan. */
export function freezingProxy(target: URL) {
  interface Link {
    frozen: boolean;
    upstream: { write(data: Uint8Array): number; end(): void } | null;
    pending: Uint8Array[];
  }
  const links = new Set<Link>();
  const server = Bun.listen<Link>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(client) {
        const link: Link = { frozen: false, upstream: null, pending: [] };
        client.data = link;
        links.add(link);
        void Bun.connect({
          hostname: target.hostname,
          port: Number(target.port || 5432),
          socket: {
            data: (_upstream, chunk) => void client.write(chunk),
            close: () => void client.end(),
            error: () => void client.end(),
          },
        }).then((upstream) => {
          link.upstream = upstream;
          for (const chunk of link.pending.splice(0)) upstream.write(chunk);
        });
      },
      data(client, chunk) {
        const link = client.data;
        if (link.frozen) return;
        if (link.upstream === null) link.pending.push(new Uint8Array(chunk));
        else link.upstream.write(chunk);
      },
      close(client) {
        links.delete(client.data);
        client.data.upstream?.end();
      },
    },
  });
  return {
    port: server.port,
    freezeOpen: () => {
      for (const link of links) link.frozen = true;
    },
    stop: () => {
      for (const link of links) link.upstream?.end();
      server.stop(true);
    },
  };
}
