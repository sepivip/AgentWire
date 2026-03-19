import { generateApiKey, hashApiKey, verifyApiKey } from '../../src/utils/crypto';

describe('Crypto utilities', () => {
  test('generateApiKey returns key with aw_ prefix', () => {
    const key = generateApiKey();
    expect(key).toMatch(/^aw_[a-f0-9]{64}$/);
  });

  test('generateApiKey returns unique keys', () => {
    const key1 = generateApiKey();
    const key2 = generateApiKey();
    expect(key1).not.toBe(key2);
  });

  test('hashApiKey returns consistent hash', () => {
    const key = generateApiKey();
    const hash1 = hashApiKey(key);
    const hash2 = hashApiKey(key);
    expect(hash1).toBe(hash2);
  });

  test('hashApiKey returns different hashes for different keys', () => {
    const hash1 = hashApiKey(generateApiKey());
    const hash2 = hashApiKey(generateApiKey());
    expect(hash1).not.toBe(hash2);
  });

  test('verifyApiKey returns true for correct key', () => {
    const key = generateApiKey();
    const hash = hashApiKey(key);
    expect(verifyApiKey(key, hash)).toBe(true);
  });

  test('verifyApiKey returns false for wrong key', () => {
    const key = generateApiKey();
    const hash = hashApiKey(key);
    const wrongKey = generateApiKey();
    expect(verifyApiKey(wrongKey, hash)).toBe(false);
  });
});
