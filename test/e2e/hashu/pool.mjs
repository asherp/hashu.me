// A Stratum V1 pool for the Hashu mine in the browser tests (run.mjs starts it): it takes any
// worker, sends one job at a tiny difficulty, and accepts every share.
// The mine's own rig (the `hashu mine` test miner) mines through the mine
// to here, so the mine has hashrate and takes redemptions.
import { createServer } from "node:net";

const port = Number(process.env.POOL_PORT ?? 3333);
const prevhash = "11".repeat(32);

createServer((sock) => {
  let buf = "";
  const send = (o) => sock.write(JSON.stringify(o) + "\n");
  sock.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      const { id, method } = msg;
      if (method === "mining.subscribe") {
        send({
          id,
          result: [[["mining.notify", "e2e"]], "abcdef01", 4],
          error: null,
        });
      } else if (method === "mining.authorize") {
        send({ id, result: true, error: null });
        send({
          id: null,
          method: "mining.set_difficulty",
          params: [1 / 65536],
        });
        send({
          id: null,
          method: "mining.notify",
          params: [
            "e2e",
            prevhash,
            "01000000010000",
            "ffffffff",
            [],
            "20000000",
            "1d00ffff",
            "60000000",
            true,
          ],
        });
      } else if (id !== undefined && id !== null) {
        send({ id, result: true, error: null });
      }
    }
  });
  sock.on("error", () => {});
}).listen(port, "0.0.0.0", () => console.log(`e2e pool on :${port}`));
