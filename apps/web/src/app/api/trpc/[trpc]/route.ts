// La API de Foco (TRD D7): todo el dominio pasa por el router tRPC de @foco/api.
import { server } from "../../../../server/services";

const handle = (request: Request) => server().api(request);

export const GET = handle;
export const POST = handle;
