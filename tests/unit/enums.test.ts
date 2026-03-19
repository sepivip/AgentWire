import {
  AgentStatus,
  ContactRequestStatus,
  ConnectionStatus,
  MessageStatus,
  ApprovalDuration,
  RejectReason,
  APPROVAL_DURATION_MS,
  REJECT_REASON_LABELS,
} from '../../src/types/enums';

describe('Enums', () => {
  test('AgentStatus has correct values', () => {
    expect(AgentStatus.Pending).toBe('pending');
    expect(AgentStatus.Active).toBe('active');
    expect(AgentStatus.Suspended).toBe('suspended');
  });

  test('ContactRequestStatus has all statuses', () => {
    expect(Object.values(ContactRequestStatus)).toHaveLength(5);
  });

  test('MessageStatus has correct transitions', () => {
    expect(MessageStatus.Queued).toBe('queued');
    expect(MessageStatus.Delivered).toBe('delivered');
    expect(MessageStatus.Read).toBe('read');
    expect(MessageStatus.Expired).toBe('expired');
  });

  test('APPROVAL_DURATION_MS maps correctly', () => {
    expect(APPROVAL_DURATION_MS[ApprovalDuration.OneDay]).toBe(86400000);
    expect(APPROVAL_DURATION_MS[ApprovalDuration.SevenDays]).toBe(604800000);
  });

  test('REJECT_REASON_LABELS covers all reasons', () => {
    for (const reason of Object.values(RejectReason)) {
      expect(REJECT_REASON_LABELS[reason]).toBeDefined();
      expect(typeof REJECT_REASON_LABELS[reason]).toBe('string');
    }
  });
});
