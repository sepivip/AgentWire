import { encodeCallbackData, decodeCallbackData, TelegramCallbackData } from '../../src/types/telegram';

describe('Telegram callback data encoding', () => {
  test('encode/decode approve', () => {
    const data: TelegramCallbackData = { action: 'approve', request_id: '12345678-abcd', duration: '1d' };
    const encoded = encodeCallbackData(data);
    expect(encoded).toBe('aw:a:12345678:1d');
    expect(encoded.length).toBeLessThanOrEqual(64);

    const decoded = decodeCallbackData(encoded);
    expect(decoded).toEqual({ action: 'approve', request_id: '12345678', duration: '1d' });
  });

  test('encode/decode reject', () => {
    const data: TelegramCallbackData = { action: 'reject', request_id: 'abcdef12-9999' };
    const encoded = encodeCallbackData(data);
    expect(encoded).toBe('aw:r:abcdef12');

    const decoded = decodeCallbackData(encoded);
    expect(decoded).toEqual({ action: 'reject', request_id: 'abcdef12' });
  });

  test('encode/decode block', () => {
    const data: TelegramCallbackData = { action: 'block', request_id: '11223344-5566' };
    const encoded = encodeCallbackData(data);
    expect(encoded).toBe('aw:b:11223344');

    const decoded = decodeCallbackData(encoded);
    expect(decoded).toEqual({ action: 'block', request_id: '11223344' });
  });

  test('encode/decode reject_reason', () => {
    const data: TelegramCallbackData = { action: 'reject_reason', request_id: 'aabbccdd-eeff', reason: 'not_interested' };
    const encoded = encodeCallbackData(data);
    expect(encoded).toBe('aw:rr:aabbccdd:not_interested');

    const decoded = decodeCallbackData(encoded);
    expect(decoded).toEqual({ action: 'reject_reason', request_id: 'aabbccdd', reason: 'not_interested' });
  });

  test('decode returns null for invalid data', () => {
    expect(decodeCallbackData('invalid')).toBeNull();
    expect(decodeCallbackData('xx:a:123:1d')).toBeNull();
    expect(decodeCallbackData('aw:z:123')).toBeNull();
  });

  test('all encoded values fit in 64 bytes', () => {
    const cases: TelegramCallbackData[] = [
      { action: 'approve', request_id: '12345678-long-uuid-here', duration: '7d' },
      { action: 'reject', request_id: '12345678-long-uuid-here' },
      { action: 'block', request_id: '12345678-long-uuid-here' },
      { action: 'reject_reason', request_id: '12345678-long', reason: 'security_concern' },
    ];
    for (const data of cases) {
      const encoded = encodeCallbackData(data);
      expect(Buffer.byteLength(encoded, 'utf-8')).toBeLessThanOrEqual(64);
    }
  });
});
