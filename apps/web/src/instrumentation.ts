// Arranque del servidor de Next: crea los servicios y valida la configuración antes de la primera
// petición. Con variables que no valen, el proceso sale con 1 (loadEnvOrExit).
export async function register() {
  if (process.env["NEXT_RUNTIME"] !== "nodejs") return;
  const { server } = await import("./server/services");
  server();
}
