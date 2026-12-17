import type { WebModule } from "@aihot/web/modules";
import { L } from "@aihot/contracts/i18n";
import { IconGlobe, IconImage } from "@aihot/web/components/icons";

const to = "/creative";
const label = L("创作素材", "Creative library");
const sources = { to: "/sources", label: L("信源设置", "My sources") };

export const creativeWeb: WebModule = {
  name: "creative",
  agent: () => import("./web/agent-part.tsx"),
  sidebar: {
    sectionKey: "content", section: L("内容", "News"),
    items: [
      { to, label, icon: IconImage, nofollow: true },
      { ...sources, icon: IconGlobe, nofollow: true },
    ],
  },
  tabs: [{ key: "creative", to, label: L("素材", "Library"), icon: IconImage }],
  tools: [
    { to, label, icon: <IconImage size={20} /> },
    { ...sources, icon: <IconGlobe size={20} /> },
  ],
};
