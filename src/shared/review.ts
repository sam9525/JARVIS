export type ChangeStatus = "added" | "modified" | "deleted";

export interface ChangedFile {
  id: string;
  status: ChangeStatus;
}

export interface UnreadFile {
  id: string;
  imports: string[];
}

export interface Review {
  branch: string;
  /** the project folder in the build's own copy; an id is relative to it */
  folder: string;
  changed: ChangedFile[];
  changedTests: number;
  affectedTotal: number;
  unreadTotal: number;
  unread: UnreadFile[];
  hubs: { id: string; unread: number }[];
  edges: { source: string; target: string }[];
  checks: string;
  noReads: boolean;
  noIndex: boolean;
}

export type ReviewResult =
  { ok: true; review: Review } | { ok: false; error: string };
