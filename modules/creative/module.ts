import type { ModuleDeclaration } from "@aihot/contracts/modules";

export const creative: ModuleDeclaration = {
  name: "creative",
  apiPaths: [/^\/api\/personal(?:\/|$)/],
  pages: [
    { path: "creative", file: "web/page.tsx", id: "creative" },
    { path: "sources", file: "web/sources.tsx", id: "personal-sources" },
  ],
};
