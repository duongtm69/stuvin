/** Public metadata contract. Email bodies, hashes, keys and credentials stay on the server. */
export const emailJournalFilters = [
  "ALL",
  "ATTENTION",
  "PENDING",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "REJECTED",
  "UNKNOWN",
  "EXPIRED",
  "CANCELLED",
  "BOUNCED",
  "FAILED",
  "COMPLAINED",
] as const;
export type EmailJournalFilter = (typeof emailJournalFilters)[number];
export interface EmailJournalRow {
  id: string;
  status: string;
  purpose: string;
  recipientEmail: string | null;
  subject: string | null;
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  deliveryConfirmedAt: string | null;
  payloadAvailable: boolean;
  deliveryConflict: boolean;
  needsAttention: boolean;
  attemptCount: number;
  historyPurgedAt: string | null;
}
export interface EmailJournalList {
  items: EmailJournalRow[];
  nextCursor: string | null;
  canInspect: boolean;
  timezone: string;
}
export interface EmailJournalDetail {
  item: EmailJournalRow;
  attempts: {
    id: string;
    number: number;
    state: string;
    providerMessageId: string | null;
    errorCode: string | null;
    startedAt: string;
    completedAt: string | null;
  }[];
  receipts: {
    id: string;
    eventId: string;
    eventType: string;
    status: string;
    providerMessageId: string;
    errorCode: string | null;
    occurredAt: string;
    receivedAt: string;
    processedAt: string | null;
  }[];
  nextAttempt: number | null;
  nextReceipt: string | null;
  verifications: EmailVerificationView[];
  nextVerification: string | null;
}
export interface EmailVerificationView {
  id: string;
  outcome: string;
  errorCode: string | null;
  providerMessageId: string | null;
  lastEvent: string | null;
  proposedState: string | null;
  checkedAt: string | null;
  expiresAt: string;
  appliedAt: string | null;
  resultState: string | null;
}
