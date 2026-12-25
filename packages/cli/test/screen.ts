// Una terminal de mentira: guarda lo que Ink dibuja y deja pulsar teclas.
import { PassThrough } from "node:stream";

export function fakeScreen(columns = 80) {
  const drawn: string[] = [];
  const stdout = Object.assign(new PassThrough(), { columns, rows: 30, isTTY: true });
  stdout.on("data", (chunk: Buffer) => drawn.push(chunk.toString()));
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: () => stdin,
    ref: () => stdin,
    unref: () => stdin,
  });
  return {
    screen: {
      stdout: stdout as unknown as NodeJS.WriteStream,
      stdin: stdin as unknown as NodeJS.ReadStream,
    },
    press: (key: string) => void stdin.write(key),
    /** Todo lo dibujado, con sus secuencias. */
    raw: () => drawn.join(""),
    text: () => Bun.stripANSI(drawn.join("")),
  };
}
