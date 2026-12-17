import { decode, duplicate, type Card } from "../cards.ts";

export type LibrarySnapshot = { revision: number; cards: Card[] };
export type ImportPlan = LibrarySnapshot & { added: number; duplicates: number; total: number };
const path = "/api/personal/creative";
const fields = new Set(["kind", "title", "source", "body", "context", "evidence", "progress", "id", "updated"]);
const progress = new Set(["status", "note", "artifact", "version", "confirmed"]);

// Legacy exports are plain card arrays. A future schema must never be flattened to this one.
export function readCards(raw: string | null): Card[] | null {
  const rows = decode(raw);
  if (!rows || raw === null) return rows;
  const parsed = JSON.parse(raw);
  for (const c of parsed) {
    if (Object.keys(c).some(k => !fields.has(k)) ||
      (c.progress && Object.keys(c.progress).some(k => !progress.has(k)))) return null;
  }
  return rows;
}

async function request(action: string, data?: unknown) {
  const res = await fetch(path + action, {
    cache: "no-store", credentials: "same-origin", mode: "same-origin", redirect: "error",
    ...(data === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    }),
  });
  if (res.status === 409) throw new Error("conflict");
  if (res.status === 401 || res.status === 403) throw new Error("locked");
  if (res.status === 400 || res.status === 413) throw new Error("invalid");
  if (!res.ok) throw new Error("unavailable");
  return res.json();
}

function snapshot(value: unknown): LibrarySnapshot {
  const s = value as LibrarySnapshot;
  const cards = Array.isArray(s?.cards) ? readCards(JSON.stringify(s.cards)) : null;
  if (!cards || !Number.isSafeInteger(s.revision) || s.revision < 0) throw new Error("invalid");
  return { revision: s.revision, cards };
}

export async function openLibrary() {
  return snapshot(await request(""));
}

function merged(current: Card[], incoming: Card[]) {
  const rows = [...current];
  for (const card of incoming) {
    if (!rows.some(c => c.id === card.id) && !duplicate(rows, card)) rows.push(card);
  }
  return rows;
}

export async function planImport(current: LibrarySnapshot, cards: Card[]): Promise<ImportPlan> {
  const result = await request("/preview", { cards });
  if (result?.revision !== current.revision) throw new Error("conflict");
  const total = merged(current.cards, cards).length;
  const added = total - current.cards.length;
  if (result.added !== added || result.total !== total || result.duplicates !== cards.length - added) throw new Error("invalid");
  return { revision: current.revision, cards, total, added, duplicates: cards.length - added };
}

export async function commitLibrary(current: LibrarySnapshot, cards: Card[], action: "save" | "import") {
  const saved = snapshot(await request("/" + action, { revision: current.revision, cards }));
  const expected = snapshot({ revision: 0, cards: action === "save" ? cards : merged(current.cards, cards) }).cards;
  const readback = await openLibrary();
  // The POST may have committed even if its response was lost. Never auto-retry a replacement.
  if (readback.revision !== saved.revision || JSON.stringify(saved.cards) !== JSON.stringify(expected)
    || JSON.stringify(readback.cards) !== JSON.stringify(expected)) throw new Error("unconfirmed");
  return readback;
}
