// Site operator command: no HTTP route, credential provisioning, scheduler or collector startup.
import { isIP } from "node:net";
import { parseArgs, type ParseArgsOptionDescriptor } from "node:util";
import { isBlockedAddress } from "@aihot/backend/lib/url";

const HELP = [
  "用法：node --env-file-if-exists=.env scripts/manage-sources.ts <命令>",
  "  list [--q 搜索词] [--page 页码] [--state enabled|paused]",
  "  inspect --id ID",
  "  add --id ID --name 名称 --kind rss|web_list --url 公共网址 --actor 操作者",
  "      [--interval 分钟] [--published-after UTC时间] [--article-prefix 文章地址前缀/]",
  "      网页列表还须填写 --item-selector 卡片 --link-selector 链接 --date-selector 日期",
  "  preview --id ID --confirm-fetch",
  "  enable|pause --id ID --version inspect给出的版本 --actor 操作者 --reason 理由",
  "新增不会采集；预览只读取列表，启用须另行确认。详见 docs/site-source-management.md。",
].join("\n");

const VALUE: ParseArgsOptionDescriptor = { type: "string" };
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const NEW_ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
const PUBLIC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

type Draft = {
  id: string;
  name: string;
  kind: "rss" | "web_list";
  config: Record<string, unknown>;
  enabled: false;
  site_fulltext: false;
  syndicate_fulltext: false;
  interval_minutes: number;
};

type Command =
  | { type: "help" }
  | { type: "list"; q?: string; page: number; enabled?: "true" | "false" }
  | { type: "inspect" | "preview"; id: string }
  | { type: "add"; draft: Draft; actor: string }
  | { type: "enable" | "pause"; id: string; version: string; actor: string; reason: string };

function options(args: string[], keys: Record<string, ParseArgsOptionDescriptor>) {
  const parsed = parseArgs({ args, options: keys, strict: true, allowPositionals: false, tokens: true });
  const names = parsed.tokens.flatMap(t => t.kind === "option" ? [t.name] : []);
  if (new Set(names).size !== names.length) throw new Error("每个选项只能填写一次");
  return parsed.values;
}

function value(values: ReturnType<typeof options>, key: string, max: number, required: true): string;
function value(values: ReturnType<typeof options>, key: string, max: number, required?: false): string | undefined;
function value(values: ReturnType<typeof options>, key: string, max: number, required = false): string | undefined {
  const val = values[key];
  if (val === undefined && !required) return undefined;
  if (typeof val !== "string" || !val.trim() || val.length > max || /\p{Cc}/u.test(val)) {
    throw new Error("请填写有效的 --" + key);
  }
  return val.trim();
}

function range(input: string | undefined, fallback: number, min: number, max: number, key: string): number {
  if (input === undefined) return fallback;
  const n = Number(input);
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error("--" + key + " 须是 " + min + " 到 " + max + " 之间的整数");
  }
  return n;
}

function utc(input: string, label: string): string {
  const date = new Date(input);
  if (!PUBLIC_TIME.test(input) || !Number.isFinite(+date)
      || date.toISOString() !== (input.includes(".") ? input : input.replace(/Z$/, ".000Z"))) {
    throw new Error("--" + label + " 须使用有效的 UTC 时间（YYYY-MM-DDTHH:mm:ssZ）");
  }
  return date.toISOString();
}

/** Offline input validation only. Actual collection must still use the guarded HTTP stack. */
function address(input: unknown): URL {
  const u = typeof input === "string" && /^https?:\/\//i.test(input) && !/\s|\\/u.test(input)
    ? URL.parse(input) : null;
  if (!u || u.username || u.password || u.hash) throw new Error("只支持无账号、密码和片段的 HTTP(S) 网址");
  const h = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(h) ? isBlockedAddress(h) : !h.includes(".") || /\.(?:local|internal|localhost)$/.test(h)) {
    throw new Error("只支持公共网站地址");
  }
  if (h === "r.jina.ai" || h === "s.jina.ai") throw new Error("此命令不配置付费阅读代理");
  if ([...u.searchParams.keys()].some(k => /(?:token|password|secret|signature|api[-_]?key|auth)/i.test(k))) {
    throw new Error("不要在网站地址中填写凭据");
  }
  return u;
}

function validatedId(input: string, add = false): string {
  if (!(add ? NEW_ID : ID).test(input)) throw new Error("无效的信源 ID；新增 ID 请用 3–80 个小写字母、数字或连字符");
  return input;
}

export function parseSourceCommand(argv: string[], now = Date.now()): Command {
  const [command, ...args] = argv;
  if (!command || (["help", "--help", "-h"].includes(command) && !args.length)) return { type: "help" };
  if (command === "list") {
    const v = options(args, { q: VALUE, page: VALUE, state: VALUE });
    const state = value(v, "state", 7);
    if (state !== undefined && state !== "enabled" && state !== "paused") throw new Error("无效的 --state");
    return { type: command, q: value(v, "q", 200), page: range(value(v, "page", 5), 1, 1, 10000, "page"),
      enabled: state === "enabled" ? "true" : state === "paused" ? "false" : undefined };
  }
  if (command === "inspect" || command === "preview") {
    const v = options(args, command === "preview" ? { id: VALUE, "confirm-fetch": { type: "boolean" } } : { id: VALUE });
    if (command === "preview" && v["confirm-fetch"] !== true) throw new Error("预览会访问网站；明确同意请加 --confirm-fetch");
    return { type: command, id: validatedId(value(v, "id", 80, true)) };
  }
  if (command === "enable" || command === "pause") {
    const v = options(args, { id: VALUE, version: VALUE, actor: VALUE, reason: VALUE });
    return {
      type: command, id: validatedId(value(v, "id", 80, true)), version: utc(value(v, "version", 30, true), "version"),
      actor: value(v, "actor", 120, true), reason: value(v, "reason", 300, true),
    };
  }
  if (command !== "add") throw new Error("未知命令；请用 --help 查看用法");
  const v = options(args, {
    id: VALUE, name: VALUE, kind: VALUE, url: VALUE, actor: VALUE, interval: VALUE, "published-after": VALUE,
    "article-prefix": VALUE, "item-selector": VALUE, "link-selector": VALUE, "date-selector": VALUE,
  });
  const kind = value(v, "kind", 10, true);
  if (kind !== "rss" && kind !== "web_list") throw new Error("--kind 仅支持 rss 或 web_list");
  const url = address(value(v, "url", 2048, true)).href;
  const prefixInput = kind === "web_list" ? value(v, "article-prefix", 2048, true) : value(v, "article-prefix", 2048);
  const prefix = prefixInput ? address(prefixInput) : undefined;
  if (prefix && (prefix.search || !prefix.pathname.endsWith("/"))) throw new Error("文章前缀须为不带参数、以 / 结尾的网址");
  const configuredTime = value(v, "published-after", 30);
  const publishedAfter = configuredTime ? utc(configuredTime, "published-after") : new Date(now - 14 * 86_400_000).toISOString();
  if (Date.parse(publishedAfter) > now) throw new Error("--published-after 不得晚于当前时间");
  const config: Record<string, unknown> = {
    publishedAfter, sortByPublishedAt: true, _aihot: { initialBackfillLimit: 10 },
    ...(prefix ? { allowUrlPrefixes: [prefix.href] } : {}),
  };
  if (kind === "rss") {
    if (v["item-selector"] || v["link-selector"] || v["date-selector"]) throw new Error("RSS 不接受网页选择器");
    config.feedUrl = url;
  } else {
    Object.assign(config, {
      url, parseMode: "html", itemSelector: value(v, "item-selector", 300, true),
      linkSelector: value(v, "link-selector", 300, true), publishedAtSelector: value(v, "date-selector", 300, true),
    });
  }
  return {
    type: command, actor: value(v, "actor", 120, true),
    draft: {
      id: validatedId(value(v, "id", 80, true), true), name: value(v, "name", 200, true),
      kind, config, enabled: false, site_fulltext: false, syndicate_fulltext: false,
      interval_minutes: range(value(v, "interval", 4), 120, 30, 1440, "interval"),
    },
  };
}

/** Do not put parameters (which can include secrets in old sources) into screenshots or shell logs. */
function displayUrl(input: unknown): string | null {
  const u = typeof input === "string" ? URL.parse(input) : null;
  return u && ["http:", "https:"].includes(u.protocol) ? u.origin + u.pathname : null;
}

function checkFreeWebsite(source: { kind: string; config: Record<string, unknown> }): { kind: "rss" | "web_list"; config: Record<string, unknown> } {
  const { kind, config } = source;
  if ((kind !== "rss" && kind !== "web_list") || config.adapter !== undefined || config.detail !== undefined) {
    throw new Error("此命令只支持直接读取的 RSS 或网页列表；其他采集方式须按站点运维流程审核");
  }
  address(kind === "rss" ? config.feedUrl : config.url);
  return { kind, config };
}

async function run(command: Exclude<Command, { type: "help" }>) {
  if (!process.env.DATABASE_URL?.trim()) throw new Error("请明确指定目标站点的 DATABASE_URL");
  const { closeDb } = await import("@aihot/backend/db");
  try {
    const admin = await import("@aihot/backend/admin/sources");
    if (command.type === "list") {
      const result = await admin.listSources(command);
      return { page: result.page, totals: result.totals, rows: result.rows.map(({ id, name, kind, enabled, health, next_fetch_at }) => ({ id, name, kind, enabled, health, next_fetch_at })) };
    }
    if (command.type === "add") {
      const result = await admin.createSource(command.draft, command.actor);
      if (!result.created) throw new Error("网址已登记：使用既有信源 " + result.duplicate.id);
      const { id, name, kind, enabled, health, updated_at: version } = result.source;
      return { id, name, kind, enabled, health, version };
    }
    const detail = await admin.sourceDetail(command.id);
    if (!detail) throw new Error("找不到信源 " + command.id);
    const { source } = detail;
    const version = new Date(source.updated_at).toISOString();
    if (command.type === "inspect") {
      const { id, name, kind, enabled, health, interval_minutes, config } = source;
      return { id, name, kind, enabled, health, interval_minutes, version, stats: detail.stats,
        address: displayUrl(config.feedUrl ?? config.url), hasQuery: typeof (config.feedUrl ?? config.url) === "string"
          && !!URL.parse(String(config.feedUrl ?? config.url))?.search };
    }
    if (command.type === "preview" || command.type === "enable") {
      const { config } = await import("@aihot/backend/config");
      if (config.allowPrivateNetworkFetch || config.privateFeedHosts.length || !config.egressPinDns) {
        throw new Error("预览和启用要求保留公共网络检查，以及出站代理的 DNS 地址锁定");
      }
      const validated = checkFreeWebsite(source);
      if (command.type === "preview") {
        // Preview the validated snapshot, not a second DB read that could pick up other settings meanwhile.
        const result = await admin.previewSource({ id: source.id, ...validated });
        return { id: source.id, version, count: result.count, items: result.items.map(({ title, url, publishedAt }) => ({
          title, url: displayUrl(url), publishedAt,
        })) };
      }
    }
    if (command.type !== "enable" && command.type !== "pause") throw new Error("未知命令");
    if (command.version !== version) throw new Error("信源已变更，请用 inspect 重新核对版本");
    const enabled = command.type === "enable";
    if (source.enabled === enabled) return { id: source.id, enabled, health: source.health, version, changed: false };
    const res = await admin.updateSource(source.id, { patch: { enabled }, version, reason: command.reason }, command.actor);
    if (!res) throw new Error("信源已不存在");
    return { id: source.id, enabled: res.enabled, health: res.health, version: res.updated_at, changed: true };
  } finally {
    await closeDb();
  }
}

if (import.meta.main) {
  try {
    const command = parseSourceCommand(process.argv.slice(2));
    console.log(command.type === "help" ? HELP : JSON.stringify(await run(command), null, 2));
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    // DB errors may include connection or statement details; show only operator-actionable errors.
    const known = !["PostgresError", "ZodError"].includes(error instanceof Error ? error.name : "");
    console.error(known ? message.replace(/\p{Cc}/gu, " ").slice(0, 400) : "无法处理信源；请检查数据库或信源配置");
    process.exitCode = 1;
  }
}
