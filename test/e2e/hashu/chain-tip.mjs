// A stand-in Esplora for the Hashu mine's epoch clock (HASHU_EPOCHS):
// answers GET /api/blocks/tip/height with a height the tests set with
// POST /height {"height": n}, so epochs rotate on demand, offline.
import { createServer } from "node:http";

let height = Number(process.env.CHAIN_TIP_HEIGHT ?? 927000);
const port = Number(process.env.CHAIN_TIP_PORT ?? 3350);

createServer((req, res) => {
  if (req.method === "GET" && req.url.endsWith("/blocks/tip/height")) {
    res.end(String(height));
  } else if (req.method === "POST" && req.url === "/height") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      height = Number(JSON.parse(body).height);
      res.end(String(height));
    });
  } else {
    res.statusCode = 404;
    res.end();
  }
}).listen(port, process.env.CHAIN_TIP_HOST ?? "0.0.0.0", () =>
  console.log(`chain tip ${height} on :${port}`)
);
