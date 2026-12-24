/** La IP que pone el proxy, como la lee Better Auth: la primera de `x-forwarded-for`. */
export const forwardedIp = (headers: Headers): string | null =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null;
