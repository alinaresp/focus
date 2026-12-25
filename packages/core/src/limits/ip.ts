/** La IP de quien llega al proxy, para contar por ella: la última de `x-forwarded-for`, la única que
 * escribe el proxy de delante. Las anteriores puede mandarlas el cliente: Traefik las borra o añade
 * detrás según su configuración, y leer la primera dejaría estrenar cupo en cada petición. De una
 * IPv6 cuenta su red /64, que es lo que tiene una sola conexión. */
export function forwardedIp(headers: Headers): string | null {
  const last = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (last === undefined || last === "") return null;
  return last.includes(":") ? network(last) : last.slice(0, 64);
}

/** La red /64 de una IPv6 con cualquier grafía; una IPv4 escrita como IPv6, entera. */
function network(ip: string): string {
  const url = `http://[${ip}]`;
  if (!URL.canParse(url)) return ip.slice(0, 64);
  const canonical = new URL(url).hostname.slice(1, -1);
  if (canonical.startsWith("::ffff:")) return canonical;
  const [head = "", tail] = canonical.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const zeros = Array<string>(8 - left.length - right.length).fill("0");
  return `${[...left, ...zeros, ...right].slice(0, 4).join(":")}::/64`;
}
