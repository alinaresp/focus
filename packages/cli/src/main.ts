#!/usr/bin/env bun
// Arranque del binario `foco`.
import { version } from "../package.json";
import { processIo } from "./io";
import { run } from "./run";

// Sin `process.exit`: la salida que quede por escribir en una tubería sale entera.
process.exitCode = await run(process.argv.slice(2), processIo(), version);
