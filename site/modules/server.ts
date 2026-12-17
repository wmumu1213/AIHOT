// The backend of the site's modules, installed by the api and the worker when they start.
import type { ServerModule } from "@aihot/backend/modules";
import { creativeServer } from "@aihot/creative/server";

export const SERVER_MODULES: readonly ServerModule[] = [creativeServer];
