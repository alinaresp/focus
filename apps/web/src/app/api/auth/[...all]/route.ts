// Rutas de Better Auth (TRD §9): las abiertas las decide `createAuth`, no esta ruta.
import { server } from "../../../../server/services";

const handle = (request: Request) => server().auth.handler(request);

export const GET = handle;
export const POST = handle;
