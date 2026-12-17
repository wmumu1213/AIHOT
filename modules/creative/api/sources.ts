import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createSource, previewSource, updateSource } from "@aihot/backend/admin/sources";
import { address, canPreview, checkFreeWebsite, displayUrl } from "@aihot/backend/admin/source-website";
import { collectionEnabled, config } from "@aihot/backend/config";
import { sql } from "@aihot/backend/db";
import type { PersonalSource, PersonalSources, SourcePreview } from "../source-types.ts";
import { requireOwner } from "./owner.ts";

const ref = { id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/), version: z.iso.datetime() };
const commands = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), page: z.number().int().min(1).max(10000).default(1) }),
  z.strictObject({ action: z.literal("add"), name: z.string().trim().max(120).regex(/^[^\p{Cc}]*$/u).default(""),
    url: z.string().trim().min(1).max(2048), interval: z.number().int().min(30).max(1440).default(120) }),
  z.strictObject({ action: z.literal("preview"), ...ref, confirm: z.literal(true) }),
  z.strictObject({ action: z.literal("enable"), ...ref, ticket: z.uuid() }),
  z.strictObject({ action: z.literal("pause"), ...ref }),
]);

type Stored = {
  id: string; name: string; kind: string; enabled: boolean; health: string; updated_at: Date;
  last_ok_at: Date | null; interval_minutes: number; config: Record<string, unknown>;
};

function publicFeed(input: unknown) {
  try {
    const url = address(input);
    if (url.protocol === "https:" && !url.port && !url.search && typeof input === "string" && !/[?#]/.test(input)) return url;
  } catch {
    // Invalid and credential-bearing URLs are never echoed to the browser.
  }
  return null;
}

// Deliberately smaller than the operator command: no custom credentials, requests, detail or paid providers.
const feedSettings = new Set(["feedUrl", "publishedAfter", "sortByPublishedAt", "preserveUrlFragment", "_aihot"]);
function supported(row: Stored) {
  if (row.kind !== "rss" || !row.config || Object.keys(row.config).some(k => !feedSettings.has(k))) return false;
  if (!publicFeed(row.config.feedUrl)) return false;
  try { checkFreeWebsite(row); return true; } catch { return false; }
}

function expose(row: Stored): PersonalSource {
  const canManage = supported(row);
  return {
    id: row.id, name: row.name, enabled: row.enabled, health: row.health,
    lastOk: row.last_ok_at?.toISOString() ?? null, interval: row.interval_minutes,
    version: row.updated_at.toISOString(), canManage,
    url: canManage ? displayUrl(row.config.feedUrl) : null,
  };
}

const pageSize = 50;
async function list(page: number): Promise<PersonalSources> {
  const rows = await sql<Stored[]>`
    SELECT id, name, kind, config, enabled, health, interval_minutes, last_ok_at, updated_at
    FROM sources WHERE kind = 'rss' ORDER BY updated_at DESC, id LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
  return { rows: rows.slice(0, pageSize).map(expose), page, more: rows.length > pageSize,
    collectEnabled: collectionEnabled(), previewAllowed: canPreview(config) };
}

async function current(id: string) {
  const [row] = await sql<Stored[]>`
    SELECT id, name, kind, config, enabled, health, interval_minutes, last_ok_at, updated_at
    FROM sources WHERE id = ${id} AND kind = 'rss'`;
  return row;
}

// Preview receipts are ephemeral. A restart drops them; activation then requires a fresh preview.
// Only an explicitly previewed, unchanged draft can be activated by the same owner.
export function registerPersonalSources(app: FastifyInstance, preview: typeof previewSource = previewSource) {
  const proofs = new Map<string, { actor: string; version: string; ticket: string; expires: number }>();
  const pending = new Set<string>();
  app.post("/api/personal/sources", { bodyLimit: 8192 }, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = requireOwner(req, reply);
    if (!actor) return reply;
    const fail = (status: number, error: string) => reply.code(status).send({ error });
    const parsed = commands.safeParse(req.body);
    if (!parsed.success) return fail(400, "请核对地址、名称和操作信息。");
    const command = parsed.data;
    try {
      if (command.action === "list") {
        const result = await list(command.page);
        return requireOwner(req, reply) ? result : reply;
      }
      if (command.action === "add") {
        const url = publicFeed(command.url);
        if (!url) return fail(400, "请填写不带账户、端口、参数和片段的公开 HTTPS 订阅地址。");
        const created = await createSource({
          id: "rss-" + randomUUID(), name: command.name || url.hostname, kind: "rss", enabled: false,
          site_fulltext: false, syndicate_fulltext: false, interval_minutes: command.interval,
          config: { feedUrl: url.href, publishedAfter: new Date(Date.now() - 14 * 86400000).toISOString(),
            sortByPublishedAt: true, _aihot: { initialBackfillLimit: 10 } },
        }, actor);
        if (!created.created) return fail(409, "订阅地址已登记，请查看已有信源。");
        return { id: created.source.id, enabled: false, version: new Date(created.source.updated_at).toISOString() };
      }

      const { id, version } = command;
      const row = await current(id);
      if (!requireOwner(req, reply)) return reply;
      if (!row || !supported(row)) return fail(400, "只支持直接读取的公开 RSS 或 Atom 订阅。");
      if (row.updated_at.toISOString() !== version) return fail(409, "信源已变更，请刷新后再操作。");
      if (command.action !== "pause" && !canPreview(config)) {
        return fail(403, "当前网络保护设置不允许预览或启用，仍可暂停。");
      }
      if (command.action === "preview") {
        if (pending.has(id) || pending.size >= 3) return fail(429, "已有预览在进行，请稍后再试。");
        pending.add(id);
        proofs.delete(id);
        try {
          const result = await preview({ id, kind: "rss", config: row.config });
          if ((await current(id))?.updated_at.toISOString() !== version) return fail(409, "预览期间信源已变更，请刷新后重新预览。");
          if (!requireOwner(req, reply)) return reply;
          const items = result.items.slice(0, 10).flatMap(({ title, url, publishedAt }) => {
            try {
              const link = displayUrl(address(url).href);
              return link && title.trim() ? [{ title: title.slice(0, 250), url: link, publishedAt: publishedAt ? new Date(publishedAt).toISOString() : null }] : [];
            } catch { return []; }
          });
          const ticket = !row.enabled && items.length ? randomUUID() : null;
          if (ticket) {
            for (const [key, proof] of proofs) if (proof.expires <= Date.now()) proofs.delete(key);
            proofs.set(id, { actor, ticket, version, expires: Date.now() + 10 * 60000 });
          }
          return { count: result.count, ticket, items } satisfies SourcePreview;
        } catch {
          return fail(502, "预览失败。请检查订阅格式、网站是否可访问或稍后重试；没有启用新信源。");
        } finally { pending.delete(id); }
      }

      const enabled = command.action === "enable";
      if (row.enabled === enabled) return fail(409, "状态已变更，请刷新。");
      if (command.action === "enable") {
        const proof = proofs.get(id);
        if (!proof || proof.version !== version || proof.actor !== actor || proof.ticket !== command.ticket || proof.expires <= Date.now()) {
          return fail(409, "请先预览此信源，并在十分钟内确认启用。");
        }
      }
      proofs.delete(id);
      const updated = await updateSource(id, {
        patch: { enabled }, version, reason: enabled ? "个人信源：预览后确认启用" : "个人信源：暂停",
      }, actor);
      if (!updated) return fail(409, "信源已不存在，请刷新。");
      return { id, enabled, version: new Date(updated.updated_at).toISOString() };
    } catch (error) {
      if ((error as { code?: string })?.code === "conflict") return fail(409, "信源已被更改，请刷新。");
      return fail(503, "无法读取或保存信源，请稍后刷新后核对。");
    }
  });
}
