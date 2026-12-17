import { defineServerModule } from "@aihot/backend/modules";
import { registerPersonalOwner } from "./api/owner.ts";
import { registerPersonalSources } from "./api/sources.ts";
import { registerPersonalCreativeStorage } from "./api/storage.ts";

export const creativeServer = defineServerModule({
  name: "creative",
  tables: { creative_library: "core" },
  http(app) {
    registerPersonalOwner(app);
    registerPersonalSources(app);
    registerPersonalCreativeStorage(app);
  },
});
