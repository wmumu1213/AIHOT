import assert from "node:assert/strict";
import test from "node:test";
import { blank, decode, duplicate, hotDraft, limit, persist, pitch, sourceUrl, validDraft, type Card } from "../cards.ts";

const title = "停车场试用新道闸";
const source = "https://example.org/story";
const card: Card = { ...blank("topic"), title, source, id: "a".repeat(32), updated: "2026-11-17T10:00:00.000Z" };
const saved = JSON.stringify([card]);

test("four different records retain required evidence, provenance and usage notes", () => {
  const idea = { ...blank("idea"), title, body: "入口拥堵时如何引导？" };
  const meme = { ...card, kind: "meme", body: "以反差呈现原意", context: "需确认授权" };
  const prompt = { ...blank("prompt"), title, body: "从[车主]视角记录[动作]", context: "手工试验，适合镜头预演" };
  assert.ok(validDraft(card));
  assert.deepEqual(validDraft(idea), idea);
  assert.equal(validDraft(meme)?.context, meme.context);
  assert.deepEqual(validDraft(prompt), prompt);
  for (const invalid of [
    { ...card, kind: "constructor" }, { ...card, kind: ["topic"] }, { ...card, title: " " }, { ...card, source: "" },
    { ...idea, body: "" }, { ...meme, source: "" }, { ...meme, context: " " }, { ...prompt, body: 4 },
    { ...prompt, context: "" }, { ...prompt, body: "字".repeat(limit.body + 1) },
  ]) assert.equal(validDraft(invalid), null);
});

test("only HTTP(S) and first-party article/event links survive, including on restore", () => {
  assert.equal(sourceUrl("  HTTPS://EXAMPLE.ORG:443/story "), source);
  assert.equal(sourceUrl("/items/ab-1"), "/items/ab-1");
  assert.equal(sourceUrl("/story/ab_2"), "/story/ab_2");
  for (const input of [
    "javascript:alert(1)", "data:text/html,hello", "//example.org", "https://user:pw@example.org",
    "file:///tmp/a", "https:///example.org", "http://e.org\\hi", "/items/../user", "/story/%2fredirect", "/account",
  ]) {
    assert.equal(sourceUrl(input), null);
    assert.equal(decode(JSON.stringify([{ ...card, source: input }])), null);
  }
});

test("a ranked event maps to one topic across headline changes; multiple ideas can retain its provenance", () => {
  const story = { title, publicId: "event-42" };
  const data = { story, summary: "试点运行中", sourceNames: ["运营方", "观察员"] };
  const topic = hotDraft(data);
  assert.ok(topic);
  assert.equal(topic.source, "/story/event-42");
  assert.equal(topic.context, "运营方 / 观察员");
  assert.equal(topic.body, data.summary);
  assert.equal(hotDraft({ ...data, story: { title, publicId: "../out" } }), null);
  const rows = [{ ...card, ...topic }];
  assert.equal(duplicate(rows, { ...topic, title: "更新进展" }), true);
  assert.equal(duplicate(rows, { ...topic, source: "/story/event-43" }), false);
  const draft = pitch(topic);
  assert.equal(draft.kind, "idea");
  assert.equal(draft.source, topic.source);
  assert.equal(duplicate(rows, draft), false);
  const ideas = [{ ...card, ...draft }];
  assert.equal(duplicate(ideas, draft), true);
  assert.equal(duplicate(ideas, { ...draft, body: "另一个切入点" }), false);
});

test("local pitch templates preserve the source and distinguish parking, charging, video and enterprise checks", () => {
  for (const [subject, evidence] of [["停车", "找位时间"], ["超充", "充电区间"], ["视频", "可用秒数"], ["企业工作流", "复核"]]) {
    const proposed = pitch({ ...card, title: subject! });
    assert.ok(proposed.body.includes(evidence!));
    assert.match(proposed.body, /开场提问：[\s\S]+镜头设计：[\s\S]+拍前验证：/);
    assert.ok(validDraft(proposed));
  }
  assert.match(pitch({ ...card, kind: "meme", context: "核对出处", body: "原梗" }).body, /不照搬/);
});

test("local backup round trip rejects corrupt, oversized, ambiguous or unsafe payloads without partial restores", () => {
  assert.deepEqual(decode(null), []);
  assert.deepEqual(decode(saved), [card]);
  assert.deepEqual(decode(JSON.stringify([{ ...card, unexpectedField: "remove" }])), [card]);
  for (const raw of ["", "{", "{}", "[true]", JSON.stringify([card, card]), JSON.stringify([{ ...card, id: "oops" }]),
    JSON.stringify([{ ...card, updated: "+275760-09-13T00:00:00.000Z" }]),
    JSON.stringify([card, { ...card, id: "b".repeat(32), updated: "invalid" }]), JSON.stringify(Array(501).fill(card))]) {
    assert.equal(decode(raw), null);
  }
});

test("newer browser tabs, blocked storage, quota errors and invalid writes cannot erase existing cards", () => {
  let stored: string | null = null;
  const write = (raw: string) => { stored = raw; return true; };
  const read = () => stored;
  assert.equal(persist([card], null, read, () => false), "failed");
  assert.equal(stored, null);
  assert.equal(persist([card], null, read, write), "saved");
  assert.equal(stored, saved);
  assert.equal(persist([], null, read, write), "changed");
  assert.equal(persist([], saved, read, () => false), "failed");
  assert.equal(persist([{ ...card, source: "javascript:alert(1)" }], saved, read, write), "invalid");
  assert.equal(stored, saved);
  assert.equal(persist([], saved, read, write), "saved");
  assert.equal(stored, "[]");
});

test("a creative outline keeps source evidence separate from the hypothesis, with no automatic adoption", () => {
  const topic = hotDraft({ story: { title, publicId: "event-4" }, sourceNames: ["本地消息"], summary: "此处仅为站内摘要" });
  assert.ok(topic);
  const draft = pitch(topic);
  assert.equal(draft.evidence, title + "\n此处仅为站内摘要");
  assert.ok(!draft.body.includes("此处仅为站内摘要"));
  assert.equal(draft.source, topic.source);
  assert.equal(draft.progress, undefined);
  assert.equal(pitch({ ...topic, body: "字".repeat(6000) }).evidence?.length, 1000);
  assert.equal(validDraft({ ...topic, evidence: "只有创意才能绑定依据" }), null);
  const original = { ...blank("idea"), title: "自创", body: "个人选题" };
  assert.deepEqual(decode(JSON.stringify([{ ...card, ...original }])), [{ ...card, ...original }]);
  assert.equal(validDraft({ ...original, evidence: null }), null);
  assert.equal(validDraft({ ...original, evidence: "字".repeat(1001) }), null);
});

test("only confirmed use in a named and versioned work or decision counts as adoption", () => {
  const idea = { ...card, ...pitch(card) };
  const progress = { status: "adopted", artifact: "设备改造决策", version: "v2", note: "对照 5 次", confirmed: true };
  const adopted = { ...idea, progress };
  assert.deepEqual(decode(JSON.stringify([adopted])), [adopted]);
  assert.equal(validDraft({ ...card, progress }), null);
  assert.equal(duplicate([idea], { ...idea, progress: { ...progress, status: "adopted" } }), true);
  for (const bad of [
    { artifact: "" }, { version: "  " }, { note: "字".repeat(501) }, { artifact: "字".repeat(241) }, { version: "x".repeat(81) },
    { confirmed: false }, { confirmed: 1 }, { confirmed: "true" }, { status: "copied" }, { status: "saved" }, { status: "chosen" },
  ]) {
    assert.equal(validDraft({ ...idea, progress: { ...progress, ...bad } }), null);
    assert.equal(decode(JSON.stringify([{ ...idea, progress: { ...progress, ...bad } }])), null);
  }
});

test("choosing, testing and dropping ideas remain distinct, preserving trial notes after export", () => {
  const idea = { ...card, ...pitch(card) };
  const candidate = { status: "chosen", note: "", artifact: "", version: "", confirmed: false };
  assert.deepEqual(decode(JSON.stringify([{ ...idea, progress: candidate }])), [{ ...idea, progress: candidate }]);
  assert.equal(validDraft({ ...idea, progress: { ...candidate, confirmed: true } }), null);
  for (const status of ["tried", "abandoned"]) {
    const progress = { ...candidate, status, note: "缺少入口照片" };
    assert.deepEqual(decode(JSON.stringify([{ ...idea, progress }])), [{ ...idea, progress }]);
    assert.equal(validDraft({ ...idea, progress: { ...progress, note: "  " } }), null);
    assert.equal(validDraft({ ...idea, progress: { ...progress, artifact: "not adopted" } }), null);
  }
});
