import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSourceCommand } from "../scripts/manage-sources.ts";

const args = ["add", "--id", "issuer-news", "--name", "机构动态", "--actor", "editor", "--kind"];
const now = Date.parse("2026-12-17T16:00:00Z");

test("RSS draft is never enabled, never licensed for full text, and has bounded history", () => {
  const command = parseSourceCommand([...args, "rss", "--url", "https://news.example.org/feed.xml?category=ops"], now);
  assert.equal(command.type, "add");
  assert.deepEqual(command.draft, {
    id: "issuer-news", name: "机构动态", enabled: false, kind: "rss", interval_minutes: 120,
    site_fulltext: false, syndicate_fulltext: false,
    config: { feedUrl: "https://news.example.org/feed.xml?category=ops", publishedAfter: "2026-12-03T16:00:00.000Z",
      sortByPublishedAt: true, _aihot: { initialBackfillLimit: 10 } },
  });
});

test("listing addresses require filters, links and dates instead of crawling a homepage", () => {
  const entry = [...args, "web_list", "--url", "https://news.example.org/news/"];
  const rules = ["--article-prefix", "https://news.example.org/news/", "--item-selector", "article",
    "--link-selector", "h2 a", "--date-selector", "time"];
  assert.throws(() => parseSourceCommand(entry, now), /article-prefix/);
  assert.throws(() => parseSourceCommand([...entry, ...rules.slice(0, -2)], now), /date-selector/);
  const command = parseSourceCommand([...entry, ...rules], now);
  assert.equal(command.type, "add");
  assert.deepEqual(command.draft.config.allowUrlPrefixes, ["https://news.example.org/news/"]);
  assert.equal(command.draft.config.publishedAtSelector, "time");
});

test("invalid addresses and unexpected switches are rejected before database access", () => {
  for (const url of ["file:///fixture.xml", "https://user:sample@news.example.org/feed",
    "https://news.example.org/feed?api_key=sample", "https://news.example.org/feed#section"]) {
    assert.throws(() => parseSourceCommand([...args, "rss", "--url", url], now));
  }
  const basic = [...args, "rss", "--url", "https://news.example.org/feed"];
  assert.throws(() => parseSourceCommand([...basic, "--enabled"], now));
  assert.throws(() => parseSourceCommand([...basic, "--interval", "29"], now));
  assert.throws(() => parseSourceCommand([...basic, "--interval", "30", "--interval", "31"], now));
  assert.throws(() => parseSourceCommand([...basic, "--published-after", "2026-02-31T00:00:00Z"], now));
});

test("preview requires an explicit network flag; changes require a version, operator and reason", () => {
  assert.throws(() => parseSourceCommand(["preview", "--id", "issuer-news"]), /confirm-fetch/);
  assert.deepEqual(parseSourceCommand(["preview", "--id", "issuer-news", "--confirm-fetch"]), { type: "preview", id: "issuer-news" });
  const enable = ["enable", "--id", "issuer-news", "--version", "2026-12-17T15:00:00Z", "--actor", "editor"];
  assert.throws(() => parseSourceCommand(enable), /reason/);
  assert.deepEqual(parseSourceCommand([...enable, "--reason", "Reviewed"]), {
    type: "enable", id: "issuer-news", version: "2026-12-17T15:00:00.000Z", actor: "editor", reason: "Reviewed",
  });
});
