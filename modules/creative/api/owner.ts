// The personal module is a direct, loopback-only service. It does not use the
// public site's proxy trust, development role, or retired admin session.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const sessionHours = 8;
const ttlSeconds = sessionHours * 3_600;
const sessionPath = "/api/personal/session";
const localAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const validToken = (token: unknown): token is string => typeof token === "string" && /^[0-9a-f]{64}$/.test(token);

type Owner = {
  origin: string;
  token: Buffer;
  session?: { id: string; expiresAt: number };
};
const owners = new WeakMap<FastifyInstance["server"], Owner>();

function configuration(ephemeralTestPort: boolean): Owner | null {
  const origin = process.env.PERSONAL_OWNER_ORIGIN;
  const token = process.env.PERSONAL_OWNER_TOKEN;
  if (!origin || !validToken(token) || !URL.canParse(origin)) return null;
  const url = new URL(origin);
  if ((url.port === "0" && !ephemeralTestPort) || url.protocol !== "http:" || origin !== url.origin || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return null;
  return { origin, token: Buffer.from(token, "hex") };
}

function checkBoundary(req: FastifyRequest, reply: FastifyReply): { owner: Owner; cookie: string } | null {
  reply.header("Cache-Control", "private, no-store");
  const owner = owners.get(req.server.server);
  if (!owner) {
    reply.code(403).send({ error: "personal_disabled" });
    return null;
  }
  const expected = new URL(owner.origin);
  const listener = req.server.server.address();
  if (expected.port === "0" && listener && typeof listener !== "string") expected.port = String(listener.port);
  const headers = req.raw.headers;
  const read = req.method === "GET" || req.method === "HEAD";
  // A browser's same-origin GET may omit Origin. Writes never may.
  if (!localAddresses.has(req.raw.socket.remoteAddress ?? "") ||
      (listener && (typeof listener === "string" || !localAddresses.has(listener.address) || listener.port !== Number(expected.port || "80"))) ||
      expected.port === "0" || headers.host !== expected.host ||
      Object.keys(headers).some((key) => key === "forwarded" || key.startsWith("x-forwarded-") || key === "x-real-ip") ||
      (headers["sec-fetch-site"] !== undefined && headers["sec-fetch-site"] !== "same-origin") ||
      ((!read || headers.origin !== undefined) && headers.origin !== expected.origin)) {
    reply.code(403).send({ error: "personal_origin" });
    return null;
  }
  return { owner, cookie: "siyu_owner_" + (expected.port || "80") };
}

function signedIn(req: FastifyRequest, { owner, cookie }: { owner: Owner; cookie: string }) {
  if (!owner.session || owner.session.expiresAt <= Date.now()) return false;
  const matches = req.raw.headers.cookie?.split(";").map((c) => c.trim()).filter((c) => c.startsWith(cookie + "="));
  return matches?.length === 1 && matches[0] === cookie + "=" + owner.session.id;
}

/** Call before any personal read, preview, or mutation; return reply if null. */
export function requireOwner(req: FastifyRequest, reply: FastifyReply): string | null {
  const access = checkBoundary(req, reply);
  if (!access) return null;
  if (!signedIn(req, access)) {
    reply.code(401).send({ error: "personal_locked" });
    return null;
  }
  return "local-owner";
}

export function registerPersonalOwner(app: FastifyInstance, options: { ephemeralTestPort?: boolean } = {}) {
  const owner = configuration(options.ephemeralTestPort === true);
  if (owner) owners.set(app.server, owner);
  app.addHook("onClose", async () => { owners.delete(app.server); });
  app.get(sessionPath, async (req, reply) => {
    if (!owner) return reply.header("Cache-Control", "private, no-store").send({ enabled: false, authorized: false });
    const access = checkBoundary(req, reply);
    if (!access) return reply;
    const authorized = signedIn(req, access);
    return { enabled: true, authorized, expiresAt: authorized ? owner.session?.expiresAt : undefined };
  });
  app.post(sessionPath, { bodyLimit: 256 }, async (req, reply) => {
    const access = checkBoundary(req, reply);
    if (!access) return reply;
    const token = (req.body as { token?: unknown } | undefined)?.token;
    if (!validToken(token) || !timingSafeEqual(Buffer.from(token, "hex"), access.owner.token)) {
      return reply.code(401).send({ error: "personal_locked" });
    }
    // Only the current browser can act as the owner. Re-login and server
    // restarts invalidate older sessions; the passcode never becomes a cookie.
    const id = randomBytes(32).toString("hex");
    access.owner.session = { id, expiresAt: Date.now() + ttlSeconds * 1000 };
    return reply.header("Set-Cookie", cookieValue(access.cookie, id, ttlSeconds)).send({ authorized: true });
  });
  app.delete(sessionPath, async (req, reply) => {
    const access = checkBoundary(req, reply);
    if (!access) return reply;
    if (!signedIn(req, access)) return reply.code(401).send({ error: "personal_locked" });
    delete access.owner.session;
    return reply.header("Set-Cookie", cookieValue(access.cookie, "", 0)).send({ authorized: false });
  });
}

function cookieValue(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/api/personal; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}
