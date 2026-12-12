export const caseStatuses = [
  "open",
  "investigating",
  "awaiting-review",
  "escalated",
  "resolved",
  "dismissed",
] as const;
export type CaseStatus = (typeof caseStatuses)[number];
export const caseEntityKinds = [
  "account",
  "room",
  "main-message",
  "room-message",
  "main-report",
  "room-report",
  "relationship",
  "sanction",
  "warning",
] as const;
export type CaseEntityKind = (typeof caseEntityKinds)[number];
export type ModerationCase = {
  seq: number;
  id: string;
  title: string;
  description: string;
  status: CaseStatus;
  priority: "normal" | "high" | "urgent";
  assignee: string | null;
  actor: string;
  created: number;
  updated: number;
  version: number;
  resolution: string;
};
export type CaseDetail = {
  record: ModerationCase;
  entities: {
    id: number;
    kind: CaseEntityKind;
    target: string;
    snapshot: string;
    actor: string;
    created: number;
  }[];
  nextNotes: number | null;
  nextTimeline: number | null;
  notes: { id: number; actor: string; text: string; created: number }[];
  timeline: {
    id: number;
    actor: string;
    action: string;
    reason: string;
    result: string;
    created: number;
  }[];
};

export type CaseHistoryItem =
  CaseDetail["notes"][number] | CaseDetail["timeline"][number];
