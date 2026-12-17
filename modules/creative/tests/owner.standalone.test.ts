import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { test, type TestContext } from "node:test";
import Fastify from "fastify";
import { registerPersonalOwner, requireOwner } from "../api/owner.ts";

const endpoint = "/api/personal/session";
const path = "/api/personal/preferences";
const origin = "http://127.0.0.1:3080";
const host = "127.0.0.1:3080";

function fixture(t: TestContext, configured = origin, token = randomBytes(32).toString("hex"), ephemeralTestPort = false) {
  const app = Fastify({ trustProxy: true });
  t.after(() => app.close());
  const previous = process.env;
  try {
    process.env = { ...previous, PERSONAL_OWNER_TOKEN: token, PERSONAL_OWNER_ORIGIN: configured };
    registerPersonalOwner(app, { ephemeralTestPort });
  } finally {
    process.env = previous;
  }
  let writes = 0;
  app.route({ method: ["GET", "POST"], url: path, handler: async (req, reply) => {
    const actor = requireOwner(req, reply);
    if (!actor) return reply;
    if (req.method === "POST") writes++;
    return { actor, writes };
  } });
  async function login() {
    const res = await app.inject({ method: "POST", url: endpoint, headers: { host, origin }, payload: { token } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { authorized: true });
    const raw = String(res.headers["set-cookie"]);
    assert.match(raw, /Max-Age=28800$/);
    assert.match(raw, /HttpOnly/);
    assert.match(raw, /SameSite=Strict/);
    assert.match(raw, /Path=\/api\/personal;/);
    assert.ok(!raw.includes(token));
    return raw.split(";")[0];
  }
  return { app, login, token, writes: () => writes };
}

test("personal settings are opt-in and a malformed configuration stays disabled", async (t) => {
  for (const [address, code] of [["", ""], [origin, "short"], ["https://example.org", undefined], ["http://127.0.0.1:0", undefined], [origin + "/settings", undefined]]) {
    const { app, writes } = fixture(t, address, code);
    const status = await app.inject({ method: "GET", url: endpoint, headers: { host } });
    assert.deepEqual(status.json(), { enabled: false, authorized: false });
    const res = await app.inject({ method: "POST", url: path, headers: { host, origin } });
    assert.equal(res.statusCode, 403);
    assert.equal(writes(), 0);
  }
});

test("a local session is required for personal reads and writes; status is never cached", async (t) => {
  const { app, login, writes } = fixture(t);
  const status = await app.inject({ method: "GET", url: endpoint, headers: { host } });
  assert.deepEqual(status.json(), { enabled: true, authorized: false });
  assert.equal(status.headers["cache-control"], "private, no-store");
  for (const method of ["GET", "POST"] as const) {
    assert.equal((await app.inject({ method, url: path, headers: { origin, host } })).statusCode, 401);
  }
  const wrong = await app.inject({ method: "POST", url: endpoint, headers: { host, origin }, payload: { token: randomBytes(32).toString("hex") } });
  assert.equal(wrong.statusCode, 401);
  assert.equal(wrong.headers["set-cookie"], undefined);
  const cookie = await login();
  const read = await app.inject({ method: "GET", url: path, headers: { host, cookie } });
  assert.deepEqual(read.json(), { actor: "local-owner", writes: 0 });
  const saved = await app.inject({ method: "POST", url: path, headers: { host, origin, cookie } });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.headers["cache-control"], "private, no-store");
  assert.equal(writes(), 1);
});

test("inactive origin, unexpected request context or nonlocal connection leaves data unchanged", async (t) => {
  const { app, login, writes } = fixture(t);
  const cookie = await login();
  const headers = { host, origin, cookie };
  const inputs = [
    { headers: { host, cookie } }, { headers: { ...headers, origin: "http://localhost:3080" } },
    { headers: { ...headers, host: "localhost:3080" } }, { headers: { ...headers, "sec-fetch-site": "cross-site" } },
    { headers: { ...headers, "x-forwarded-host": host } }, { headers, remoteAddress: "192.0.2.1" },
  ];
  for (const input of inputs) {
    const result = await app.inject({ method: "POST", url: path, ...input });
    assert.equal(result.statusCode, 403);
    assert.equal(result.headers["cache-control"], "private, no-store");
  }
  assert.equal(writes(), 0);
});

test("sessions are scoped to a single instance; login and logout rotate and revoke them", async (t) => {
  const { app, login, token } = fixture(t);
  const other = fixture(t, origin, token);
  const locked = (cookie: string) => app.inject({ method: "GET", url: path, headers: { host, cookie } });
  const prior = await login();
  assert.equal((await other.app.inject({ method: "GET", url: path, headers: { host, cookie: prior } })).statusCode, 401);
  const current = await login();
  assert.notEqual(current, prior);
  assert.equal((await locked(prior)).statusCode, 401);
  const logout = await app.inject({ method: "DELETE", url: endpoint, headers: { host, origin, cookie: current } });
  assert.equal(logout.statusCode, 200);
  assert.match(String(logout.headers["set-cookie"]), /Max-Age=0/);
  assert.equal((await locked(current)).statusCode, 401);
});

test("an expired session does not write", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 5, 1) });
  const { app, login, writes } = fixture(t);
  const cookie = await login();
  t.mock.timers.tick(8 * 3_600_000 - 1);
  assert.equal((await app.inject({ method: "GET", url: path, headers: { host, cookie } })).statusCode, 200);
  t.mock.timers.tick(1);
  const res = await app.inject({ method: "POST", url: path, headers: { host, origin, cookie } });
  assert.equal(res.statusCode, 401);
  assert.equal(writes(), 0);
});

test("loopback :0 is bound to the actual port of this direct listener", async (t) => {
  const { app, token } = fixture(t, "http://127.0.0.1:0", undefined, true);
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const response = await fetch(base + endpoint, { method: "POST",
    headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ token }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const checked = await fetch(base + path, { headers: { cookie } });
  assert.deepEqual(await checked.json(), { actor: "local-owner", writes: 0 });
});

test("restarting the instance with a rotated access code invalidates the previous browser session", async (t) => {
  const old = fixture(t);
  const cookie = await old.login();
  await old.app.close();
  const current = fixture(t);
  const stale = await current.app.inject({ method: "POST", url: path, headers: { host, origin, cookie } });
  assert.equal(stale.statusCode, 401);
  const retired = await current.app.inject({ method: "POST", url: endpoint, headers: { host, origin }, payload: { token: old.token } });
  assert.equal(retired.statusCode, 401);
  assert.equal(current.writes(), 0);
  await current.login();
});
