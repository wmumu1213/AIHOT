export type PersonalSource = {
  id: string;
  name: string;
  url: string | null;
  version: string;
  enabled: boolean;
  health: string;
  lastOk: string | null;
  interval: number;
  canManage: boolean;
};

export type PersonalSources = {
  rows: PersonalSource[];
  page: number;
  more: boolean;
  collectEnabled: boolean;
  previewAllowed: boolean;
};

export type SourcePreview = {
  count: number;
  items: { title: string; url: string; publishedAt: string | null }[];
  ticket: string | null;
};
