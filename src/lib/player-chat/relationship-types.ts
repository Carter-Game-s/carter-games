export const relationshipStatuses = [
  "pending",
  "suspected",
  "confirmed",
  "insufficient",
  "dismissed",
] as const;
export type RelationshipStatus = (typeof relationshipStatuses)[number];
export const evidenceKinds = [
  "explicit-link",
  "account-continuity",
  "moderation-report",
  "prior-review",
  "voluntary-evidence",
] as const;
export type EvidenceKind = (typeof evidenceKinds)[number];
export type Relationship = {
  seq: number;
  id: string;
  first: string;
  second: string;
  status: RelationshipStatus;
  classification: EvidenceKind;
  confidence: "low" | "medium" | "high";
  evidence: string;
  notes: string;
  actor: string;
  reviewer: string | null;
  created: number;
  updated: number;
  version: number;
};
export type RelationshipAccount = {
  id: string;
  name: string;
  registered: number;
  created: number | null;
  banned: number;
  sanctions: number;
  warning: number;
  cases?: number;
  previousNames?: { name: string; changed: number }[];
};
export type RelationshipGraph = {
  edges: Relationship[];
  nodes: RelationshipAccount[];
  next: number | null;
  counts: Record<RelationshipStatus, number>;
  asOf: number;
};
export type RelationshipDetail = {
  cases?: { id: string; title: string; status: string }[];
  relationship: Relationship;
  history: {
    id: number;
    actor: string;
    status: string;
    reason: string;
    evidence: string;
    created: number;
  }[];
};
