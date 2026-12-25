// Direcciones de los servidores de los E2E y cuentas que pueden registrarse en ellos.
export const WEB_URL = "http://localhost:3100";
export const PRODUCTION_URL = "http://localhost:3101";
/** Worker de tiempo real sobre la misma base, con APP_URL = WEB_URL (TRD §8). */
export const WORKER_PORT = 3110;
export const WORKER_WS_URL = `ws://localhost:${WORKER_PORT}/ws`;
/** Lo que escribe cada servidor, en un archivo con su nombre; desde la raíz del repo. */
export const SERVER_LOGS = "test-results/servidores";

/** FOCO_SIGNUP_EMAILS de los E2E: cada test usa la suya, así el orden no importa. */
export const E2E_SIGNUP_EMAILS = [
  "vera@foco.test",
  "ivan@foco.test",
  "olga@foco.test",
  "rita@foco.test",
  "nuria@foco.test",
  "pablo@foco.test",
  "sara@foco.test",
  "teo@foco.test",
  "ursula@foco.test",
  "wendy@foco.test",
  "yago@foco.test",
  "luz@foco.test",
  "noche@foco.test",
  "abril@foco.test",
  "dalia@foco.test",
  "hugo@foco.test",
  "gema@foco.test",
  "marta@foco.test",
  "dana@foco.test",
  "fabio@foco.test",
  "gael@foco.test",
  "iker@foco.test",
  "jara@foco.test",
  "omar@foco.test",
  "nadia@foco.test",
  "tilda@foco.test",
  "lola@foco.test",
  "mateo@foco.test",
  "noa@foco.test",
  "paz@foco.test",
  "simon@foco.test",
  "vega@foco.test",
  "tomas@foco.test",
  "candela@foco.test",
  "irene@foco.test",
  "raul@foco.test",
  "berta@foco.test",
  "diego@foco.test",
  "celia@foco.test",
  "nerea@foco.test",
  "quim@foco.test",
  "lidia@foco.test",
  "saul@foco.test",
  "amparo@foco.test",
  "rocio@foco.test",
  "ines@foco.test",
  "ximena@foco.test",
  "elena@foco.test",
  "flora@foco.test",
  "julia@foco.test",
  "bruna@foco.test",
  "adela@foco.test",
  "leire@foco.test",
  "oihane@foco.test",
  "zaida@foco.test",
  "nahia@foco.test",
  "otilia@foco.test",
  "maider@foco.test",
  "ainara@foco.test",
  "nagore@foco.test",
  "garbi@foco.test",
  "olalla@foco.test",
  "itsaso@foco.test",
  "unax@foco.test",
  "salma@foco.test",
];

/** Un email que no está en la lista permitida ni tiene invitación. */
export const OUTSIDER_EMAIL = "fuera@foco.test";

export const E2E_PASSWORD = "lámpara-verde-junto-al-río-7";
