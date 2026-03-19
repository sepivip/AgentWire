export enum AgentStatus {
  Pending = 'pending',
  Active = 'active',
  Suspended = 'suspended',
}

export enum ContactRequestStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
  Blocked = 'blocked',
  Expired = 'expired',
}

export enum ConnectionStatus {
  Active = 'active',
  Expired = 'expired',
  Revoked = 'revoked',
}

export enum MessageStatus {
  Queued = 'queued',
  Delivered = 'delivered',
  Read = 'read',
  Expired = 'expired',
}

export enum ApprovalDuration {
  OneDay = '1d',
  SevenDays = '7d',
}

export enum RejectReason {
  NotInterested = 'not_interested',
  TryLater = 'try_later',
  UnknownAgent = 'unknown_agent',
  SecurityConcern = 'security_concern',
  Other = 'other',
}

export const APPROVAL_DURATION_MS: Record<ApprovalDuration, number> = {
  [ApprovalDuration.OneDay]: 24 * 60 * 60 * 1000,
  [ApprovalDuration.SevenDays]: 7 * 24 * 60 * 60 * 1000,
};

export const REJECT_REASON_LABELS: Record<RejectReason, string> = {
  [RejectReason.NotInterested]: 'Not interested',
  [RejectReason.TryLater]: 'Try later',
  [RejectReason.UnknownAgent]: 'Unknown agent',
  [RejectReason.SecurityConcern]: 'Security concern',
  [RejectReason.Other]: 'Other',
};
