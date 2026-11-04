// A separate OS process that talks to the gateway's real route handlers against one shared SQLite file.
// Used by src/app/api/two-process.test.ts. Reads a JSON spec (QS_SPEC), prints one JSON line per event.
//   {"event":"ready"}                       handlers loaded; waiting for the go file
//   {"event":"op", ...}                     one finished operation (status, body text, milliseconds)
//   {"event":"done"}                        all operations finished
import fs from "node:fs";

const spec = JSON.parse(fs.readFileSync(process.env.QS_SPEC, "utf8"));
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
// S7: POST /api/report schedules the assessment after the response. Outside a real request after() is unavailable, so
// it would run at once and compete for the write lock these tests measure. The assessment is not under test here.
(await import("@/lib/after-response")).setAfterRunnerForTests(() => {});
const reportRoute = await import("@/app/api/report/route");
const verifyRoute = await import("@/app/api/ops/reports/[id]/verify/route");

out({ event: "ready" });
// Start barrier: wait (bounded) until the parent creates the go file, so the processes begin together.
const cell = new Int32Array(new SharedArrayBuffer(4));
for (let i = 0; i < 4000 && !fs.existsSync(spec.go); i++) Atomics.wait(cell, 0, 0, 5);

const req = (method, path, body, headers = {}) =>
  new Request("http://gw.test" + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
// S3: a coordinator session the parent created in the shared file (cookie + allowed Origin); the PIN is retired.
const auth = spec.auth ?? {};

for (const [i, op] of spec.ops.entries()) {
  const t0 = Date.now();
  let res;
  if (op.op === "post") res = await reportRoute.POST(req("POST", "/api/report", op.body));
  else if (op.op === "verify") res = await verifyRoute.POST(req("POST", `/api/ops/reports/${op.id}/verify`, op.body, auth), { params: Promise.resolve({ id: op.id }) });
  else throw new Error("unknown op " + op.op);
  out({ event: "op", i, label: op.label ?? null, id: op.body?.id ?? op.id, status: res.status, text: await res.text(), ms: Date.now() - t0 });
}
out({ event: "done" });
