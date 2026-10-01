// Test double for the e2e run: accepts both the agent webhook and the recovery
// mail, verifies the webhook HMAC itself, and dumps every received message to a
// file so the password-reset chain can read the real link back out.
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.RECEIVER_PORT ?? 9911);
// A local test double, not a credential. The real secret comes from the env so
// the receiver verifies exactly what the dev server was started with.
const SECRET = process.env.ATLAS_WEBHOOK_SECRET ?? "e2e-secret";
const MAIL_DIR = process.env.RECEIVER_MAIL_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../.e2e-mail");
mkdirSync(MAIL_DIR, { recursive: true });
let seq = 0;

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => {
    body += c;
  });
  req.on("end", () => {
    const ts = req.headers["x-atlas-timestamp"];
    const sig = req.headers["x-atlas-signature"];
    const expected =
      typeof ts === "string" && typeof sig === "string"
        ? `sha256=${createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex")}`
        : null;
    let parsed = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      /* left null */
    }
    // Recreate per request: the e2e wipes this directory between runs, and a
    // failed write inside the parse try would be swallowed as a parse error.
    mkdirSync(MAIL_DIR, { recursive: true });
    seq += 1;
    const file = `${MAIL_DIR}/${seq}.json`;
    writeFileSync(file, body, "utf8");
    console.log(
      JSON.stringify({
        file,
        path: req.url,
        event: req.headers["x-atlas-event"] ?? null,
        slug: parsed?.slug ?? null,
        to: parsed?.to ?? null,
        signatureValid: expected !== null && expected === sig,
      }),
    );
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"ok":true}');
  });
}).listen(PORT, "127.0.0.1", () => console.log(`[receiver] http://127.0.0.1:${PORT}/`));
