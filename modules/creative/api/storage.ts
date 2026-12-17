import type { FastifyInstance } from "fastify";
import {
  CreativeStorageError, importCreative, previewCreativeImport, readCreative, saveCreative,
} from "../backend/storage.ts";
import { requireOwner } from "./owner.ts";

export function registerPersonalCreativeStorage(app: FastifyInstance) {
  const path = "/api/personal/creative";
  app.get(path, async (req, reply) => {
    if (!requireOwner(req, reply)) return reply;
    const snapshot = await readCreative();
    return requireOwner(req, reply) ? snapshot : reply;
  });

  for (const action of ["preview", "import", "save"] as const) {
    app.post<{ Body: { cards: unknown; revision: number } }>(path + "/" + action, async (req, reply) => {
      if (!requireOwner(req, reply)) return reply;
      try {
        const { cards, revision } = req.body ?? {};
        const result = action === "preview" ? await previewCreativeImport(cards)
          : await (action === "import" ? importCreative(cards, revision) : saveCreative(cards, revision));
        return requireOwner(req, reply) ? result : reply;
      } catch (error) {
        if (!requireOwner(req, reply)) return reply;
        if (!(error instanceof CreativeStorageError)) throw error;
        return reply.code(error.code === "conflict" ? 409 : 400).send({ error: error.code });
      }
    });
  }
}
