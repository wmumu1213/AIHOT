import { isDeepStrictEqual } from "node:util";
import { sql } from "@aihot/backend/db";
import { decode, duplicate, type Card } from "../cards.ts";

type Snapshot = { revision: number; cards: Card[] };
type Reason = "invalid" | "duplicate" | "conflict" | "limit";
export class CreativeStorageError extends Error {
  readonly code: Reason;
  constructor(code: Reason) {
    super(code);
    this.code = code;
  }
}

// Keep even a merged library small enough to restore via the API (10 MiB incl. envelope).
function checkSize(cards: unknown[]): string {
  if (cards.length > 500) throw new CreativeStorageError("limit");
  const encoded = JSON.stringify(cards);
  if (Buffer.byteLength(encoded) > 9 * 1024 * 1024) throw new CreativeStorageError("limit");
  return encoded;
}

// Share the browser's allow-list. The API never accepts raw storage, credentials or configuration.
function checked(input: unknown): Card[] {
  if (!Array.isArray(input)) throw new CreativeStorageError("invalid");
  const cards = decode(checkSize(input));
  if (!cards) throw new CreativeStorageError("invalid");
  for (const c of cards) {
    // PostgreSQL JSONB cannot represent U+0000 or unmatched UTF-16 surrogates.
    for (const value of [...Object.values(c), ...Object.values(c.progress ?? {})]) {
      if (typeof value === "string" && (value.includes("\0") || !value.isWellFormed())) {
        throw new CreativeStorageError("invalid");
      }
    }
  }
  return cards;
}

function snapshot(row?: Snapshot): Snapshot {
  if (!row) return { revision: 0, cards: [] };
  const cards = checked(row.cards);
  if (!isDeepStrictEqual(row.cards, cards)) throw new CreativeStorageError("invalid");
  return { revision: row.revision, cards };
}

// An owner-authorized GET doubles as export. No source settings, sessions or worker state.
export async function readCreative(): Promise<Snapshot> {
  const [row] = await sql<Snapshot[]>`SELECT revision, cards FROM creative_library WHERE singleton`;
  return snapshot(row);
}

// The same id must still name the exact same record. Never silently overwrite a newer edit.
// For natural duplicates, keep the existing copy; conflicting notes or adoption need human review.
function merge(current: Card[], incoming: Card[]): Card[] {
  const next = [...current];
  for (const card of incoming) {
    const byId = next.find((row) => row.id === card.id);
    if (byId) {
      if (!isDeepStrictEqual(byId, card)) throw new CreativeStorageError("conflict");
      continue;
    }
    const matching = next.find((row) => duplicate([row], card));
    if (matching) {
      if (matching.context !== card.context || matching.evidence !== card.evidence
        || !isDeepStrictEqual(matching.progress, card.progress)) throw new CreativeStorageError("conflict");
      continue;
    }
    next.push(card);
  }
  checkSize(next);
  return next;
}

export async function previewCreativeImport(input: unknown) {
  const incoming = checked(input);
  const { revision, cards } = await readCreative();
  const total = merge(cards, incoming).length;
  const added = total - cards.length;
  return { revision, added, duplicates: incoming.length - added, total };
}

// Lock only this installation's one row. The first two writers also serialize on the unique key.
// The compare, merge and update are atomic; a stale tab cannot resurrect deleted cards.
async function commit(input: unknown, revision: number, importing: boolean): Promise<Snapshot> {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new CreativeStorageError("invalid");
  const incoming = checked(input);
  if (!importing && incoming.some((c, i) => duplicate(incoming.slice(0, i), c))) {
    throw new CreativeStorageError("duplicate");
  }
  return sql.begin(async (tx) => {
    await tx`INSERT INTO creative_library (singleton, revision, cards) VALUES (true, 0, '[]') ON CONFLICT DO NOTHING`;
    const [row] = await tx<Snapshot[]>`SELECT revision, cards FROM creative_library WHERE singleton FOR UPDATE`;
    const current = snapshot(row);
    if (current.revision !== revision) throw new CreativeStorageError("conflict");
    const next = importing ? merge(current.cards, incoming) : incoming;
    if (isDeepStrictEqual(current.cards, next)) return current;
    const [saved] = await tx<Snapshot[]>`
      UPDATE creative_library SET cards = ${tx.json(next)}::jsonb, revision = revision + 1
      WHERE singleton RETURNING revision, cards`;
    if (!saved || !isDeepStrictEqual(saved.cards, next)) throw new CreativeStorageError("invalid");
    return snapshot(saved);
  });
}

export const importCreative = (input: unknown, revision: number) => commit(input, revision, true);
export const saveCreative = (input: unknown, revision: number) => commit(input, revision, false);
