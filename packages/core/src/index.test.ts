import { describe, expect, it } from 'vitest';
import { KARTLINK_CORE_VERSION } from './index';

describe('@kartlink/core bootstrap', () => {
  it('exports the core package version', () => {
    expect(KARTLINK_CORE_VERSION).toBe('0.1.0');
  });
});
