// Shared by the local operator command and the owner-only personal source module.
import { isIP } from "node:net";
import { isBlockedAddress } from "../lib/url.ts";
import { JINA_PREFIX } from "../providers/jina.ts";

const paidReaderHosts = new Set([new URL(JINA_PREFIX).hostname, "s.jina.ai"]);

export function canPreview(config: { allowPrivateNetworkFetch: boolean; privateFeedHosts: string[]; egressPinDns: boolean }) {
  return !config.allowPrivateNetworkFetch && !config.privateFeedHosts.length && config.egressPinDns;
}

/** Offline input validation only. Actual collection must still use the guarded HTTP stack. */
export function address(input: unknown): URL {
  const u = typeof input === "string" && /^https?:\/\//i.test(input) && !/\s|\\/u.test(input)
    ? URL.parse(input) : null;
  if (!u || u.username || u.password || u.hash) throw new Error("只支持无账号、密码和片段的 HTTP(S) 网址");
  const h = u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(h) ? isBlockedAddress(h) : !h.includes(".") || /\.(?:local|internal|localhost)$/.test(h)) {
    throw new Error("只支持公共网站地址");
  }
  if (paidReaderHosts.has(h)) throw new Error("此命令不配置付费阅读代理");
  if ([...u.searchParams.keys()].some(k => /(?:token|password|secret|signature|api[-_]?key|auth)/i.test(k))) {
    throw new Error("不要在网站地址中填写凭据");
  }
  return u;
}

/** Do not put parameters (which can include secrets in old sources) into screenshots or shell logs. */
export function displayUrl(input: unknown): string | null {
  const u = typeof input === "string" ? URL.parse(input) : null;
  return u && ["http:", "https:"].includes(u.protocol) ? u.origin + u.pathname : null;
}

export function checkFreeWebsite(source: { kind: string; config: Record<string, unknown> }): { kind: "rss" | "web_list"; config: Record<string, unknown> } {
  const { kind, config } = source;
  if ((kind !== "rss" && kind !== "web_list") || config.adapter !== undefined || config.detail !== undefined) {
    throw new Error("此命令只支持直接读取的 RSS 或网页列表；其他采集方式须按站点运维流程审核");
  }
  address(kind === "rss" ? config.feedUrl : config.url);
  return { kind, config };
}
