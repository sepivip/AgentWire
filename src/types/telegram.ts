// Telegram callback data structures for inline keyboard buttons

export interface ApprovalCallbackData {
  action: 'approve';
  request_id: string;
  duration: '1d' | '7d';
}

export interface RejectCallbackData {
  action: 'reject';
  request_id: string;
}

export interface BlockCallbackData {
  action: 'block';
  request_id: string;
}

export interface RejectReasonCallbackData {
  action: 'reject_reason';
  request_id: string;
  reason: string;
}

export type TelegramCallbackData =
  | ApprovalCallbackData
  | RejectCallbackData
  | BlockCallbackData
  | RejectReasonCallbackData;

// Compact encoding for Telegram callback_data (max 64 bytes)
// Format: "aw:<action>:<request_id_short>:<extra>"
export function encodeCallbackData(data: TelegramCallbackData): string {
  const shortId = data.request_id.slice(0, 8);
  switch (data.action) {
    case 'approve':
      return `aw:a:${shortId}:${data.duration}`;
    case 'reject':
      return `aw:r:${shortId}`;
    case 'block':
      return `aw:b:${shortId}`;
    case 'reject_reason':
      return `aw:rr:${shortId}:${data.reason}`;
  }
}

export function decodeCallbackData(raw: string): TelegramCallbackData | null {
  const parts = raw.split(':');
  if (parts[0] !== 'aw') return null;

  const shortId = parts[2];
  switch (parts[1]) {
    case 'a':
      return { action: 'approve', request_id: shortId, duration: parts[3] as '1d' | '7d' };
    case 'r':
      return { action: 'reject', request_id: shortId };
    case 'b':
      return { action: 'block', request_id: shortId };
    case 'rr':
      return { action: 'reject_reason', request_id: shortId, reason: parts[3] };
    default:
      return null;
  }
}
