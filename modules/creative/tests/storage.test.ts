import { gate } from "../../../tests/setup.ts";
import { pollFor } from "../../../tests/poll.ts";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { closeDb, sql } from "@aihot/backend/db";
import { registerPersonalOwner } from "../api/owner.ts";
import { registerPersonalCreativeStorage } from "../api/storage.ts";
import { importCreative, previewCreativeImport, readCreative, saveCreative } from "../backend/storage.ts";
import { blank, type Card } from "../cards.ts";

const card: Card = {
  ...blank("topic"), id: "a".repeat(32), updated: "2026-11-17T10:00:00.000Z",
  title: "新车位", source: "/story/event-7",
};
const idea: Card = {
  ...card, id: "b".repeat(32), kind: "idea", body: "跟拍车主视角", evidence: "运营方通告，仅供核对",
  progress: { status: "adopted", note: "已剪辑", artifact: "八秒样片", version: "R2", confirmed: true },
};
const seed = [card, idea];
const first = { revision: 1, cards: seed };
const empty = { revision: 0, cards: [] };
const reset = async () => { await sql`DELETE FROM creative_library`; };
beforeEach(reset);
after(closeDb);

test("preview never migrates data; repeated migration is idempotent and observable", async () => {
  const data = [...seed, { ...card, id: "c".repeat(32), title: "新版标题" }];
  assert.deepEqual(await previewCreativeImport(data), { revision: 0, added: 2, duplicates: 1, total: 2 });
  assert.deepEqual(await readCreative(), empty);
  assert.deepEqual(await importCreative(data, 0), first);
  assert.deepEqual(await previewCreativeImport(data), { revision: 1, added: 0, duplicates: 3, total: 2 });
  assert.deepEqual(await importCreative(data, 1), first);
  assert.deepEqual(await readCreative(), first);
});

test("independent restore preserves order, provenance and adoption, not unknown credentials", async () => {
  const saved = await saveCreative([{ ...card, ownerToken: "not a field" }, idea], 0);
  assert.deepEqual(saved, first);
  const backup = JSON.stringify((await readCreative()).cards);
  assert.ok(!backup.includes("ownerToken"));
  await reset(); // simulate a new instance with the same schema
  assert.deepEqual(await importCreative(JSON.parse(backup), 0), first);
  assert.deepEqual(await readCreative(), first);
});

test("invalid entries, stale import and divergent edits cannot overwrite or partly append data", async () => {
  await saveCreative(seed, 0);
  const fresh = { ...card, id: "d".repeat(32), source: "/story/event-8" };
  for (const invalid of [
    null, {}, [fresh, fresh], [fresh, { ...idea, progress: { ...idea.progress, confirmed: false } }],
    [fresh, { ...card, source: "javascript:bad" }], [fresh, { ...idea, body: "broken\0json" }],
    [fresh, { ...card, title: "\ud800" }],
  ]) {
    await assert.rejects(previewCreativeImport(invalid), { code: "invalid" });
    await assert.rejects(importCreative(invalid, 1), { code: "invalid" });
  }
  await assert.rejects(saveCreative([card, { ...card, id: "c".repeat(32) }], 1), { code: "duplicate" });
  await assert.rejects(saveCreative([], -1), { code: "invalid" });
  await assert.rejects(importCreative([fresh], 0), { code: "conflict" });
  await assert.rejects(importCreative([fresh, { ...idea, body: "另一稿" }], 1), { code: "conflict" });
  await assert.rejects(importCreative([{ ...idea, id: "f".repeat(32), progress: undefined }], 1), { code: "conflict" });
  assert.deepEqual(await readCreative(), first);
});

test("concurrent editors (including initial insert) get a single winner, never a lost update", async () => {
  for (const revision of [0, 1]) {
    const writes = await Promise.allSettled(["a", "b"].map((suffix) =>
      saveCreative([{ ...card, title: suffix + revision }], revision)));
    assert.equal(writes.filter((r) => r.status === "fulfilled").length, 1);
    const winner = writes.find((r) => r.status === "fulfilled");
    const refused = writes.find((r) => r.status === "rejected");
    assert.equal(refused?.reason.code, "conflict");
    assert.deepEqual(await readCreative(), winner?.value);
    assert.equal(winner?.value.revision, revision + 1);
  }
  assert.deepEqual(await saveCreative([], 2), { revision: 3, cards: [] });
  await assert.rejects(importCreative(seed, 2), { code: "conflict" });
});

test("an interrupted database update leaves the durable snapshot unchanged", async () => {
  await saveCreative(seed, 0);
  await sql`ALTER TABLE creative_library ADD CONSTRAINT stop_edit CHECK (revision < 2)`;
  try {
    await assert.rejects(saveCreative([], 1), { code: "23514" });
    assert.deepEqual(await readCreative(), first);
  } finally {
    await sql`ALTER TABLE creative_library DROP CONSTRAINT stop_edit`;
  }
});

test("merging an over-capacity library fails at both preview and commit without truncation", async () => {
  await saveCreative(seed, 0);
  const extra = Array.from({ length: 499 }, (_, i) => ({
    ...card, id: i.toString(16).padStart(32, "0"), source: "/story/extra-" + i,
  }));
  await assert.rejects(previewCreativeImport(extra), { code: "limit" });
  await assert.rejects(importCreative(extra, 1), { code: "limit" });
  assert.deepEqual(await readCreative(), first);
});

test("only an authenticated personal session can read, preview, migrate or replace the library", async () => {
  const origin = "http://127.0.0.1:32394";
  const token = randomBytes(32).toString("hex");
  const old = { origin: process.env.PERSONAL_OWNER_ORIGIN, token: process.env.PERSONAL_OWNER_TOKEN };
  process.env.PERSONAL_OWNER_ORIGIN = origin;
  process.env.PERSONAL_OWNER_TOKEN = token;
  const app = Fastify();
  try {
    registerPersonalOwner(app);
    registerPersonalCreativeStorage(app);
    const url = "/api/personal/creative";
    const headers = { origin, host: new URL(origin).host };
    const payload = { cards: seed, revision: 0 };
    const base = { remoteAddress: "127.0.0.1", headers };
    for (const suffix of ["", "/preview", "/import", "/save"]) {
      const reply = await app.inject({ ...base, url: url + suffix, method: suffix ? "POST" : "GET", payload: suffix ? payload : undefined });
      assert.equal(reply.statusCode, 401);
      assert.match(reply.headers["cache-control"]!, /no-store/);
    }
    const auth = await app.inject({ ...base, url: "/api/personal/session", method: "POST", payload: { token } });
    assert.equal(auth.statusCode, 200);
    const cookie = String(auth.headers["set-cookie"]).split(";")[0];
    const signedIn = { ...base, headers: { ...headers, cookie } };
    const send = (suffix: string, body: object) => app.inject({ ...signedIn, url: url + suffix, method: "POST", payload: body });
    assert.deepEqual((await send("/preview", { cards: seed })).json(), { revision: 0, added: 2, duplicates: 0, total: 2 });
    assert.deepEqual((await app.inject({ ...signedIn, url })).json(), empty);
    assert.deepEqual((await send("/import", payload)).json(), first);
    assert.equal((await send("/save", payload)).statusCode, 409);
    assert.equal((await send("/save", { cards: [] })).statusCode, 400);
    assert.deepEqual((await app.inject({ ...signedIn, url })).json(), first);
    assert.deepEqual((await send("/save", { cards: [idea], revision: 1 })).json(), { cards: [idea], revision: 2 });

    const blocked = gate();
    const release = gate();
    const hold = sql.begin(async (tx) => {
      await tx`LOCK TABLE creative_library IN ACCESS EXCLUSIVE MODE`;
      blocked.open();
      await release.promise;
    });
    try {
      await blocked.promise;
      const reading = app.inject({ ...signedIn, url }).then(result => result);
      await pollFor(async () => (await sql`
        SELECT 1 FROM pg_locks WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND relation = 'creative_library'::regclass AND mode = 'AccessShareLock' AND NOT granted`)[0],
        "creative read to block on this database before logout");
      assert.equal((await app.inject({ ...signedIn, url: "/api/personal/session", method: "DELETE" })).statusCode, 200);
      release.open();
      const denied = await reading;
      assert.equal(denied.statusCode, 401);
      assert.deepEqual(denied.json(), { error: "personal_locked" });
      assert.match(denied.headers["cache-control"]!, /no-store/);
    } finally {
      release.open();
      await hold;
    }
  } finally {
    await app.close();
    if (old.origin === undefined) delete process.env.PERSONAL_OWNER_ORIGIN;
    else process.env.PERSONAL_OWNER_ORIGIN = old.origin;
    if (old.token === undefined) delete process.env.PERSONAL_OWNER_TOKEN;
    else process.env.PERSONAL_OWNER_TOKEN = old.token;
  }
});
