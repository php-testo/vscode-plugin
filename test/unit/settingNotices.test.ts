import { describe, expect, it } from 'vitest';
import { SettingNotices } from '../../src/testo/settingNotices';

describe('SettingNotices (S10 criteria 2, 7)', () => {
  it('lets a warning through once for one value of a setting, and again after a change', () => {
    const notices = new SettingNotices();
    expect(notices.fresh('/w', 'pathMappings', [{ host: '' }])).toBe(true);
    expect(notices.fresh('/w', 'pathMappings', [{ host: '' }])).toBe(false);
    expect(notices.fresh('/w', 'pathMappings', [{ host: ' ' }])).toBe(true);
    expect(notices.fresh('/w', 'pathMappings', [{ host: '' }])).toBe(true);
  });

  it('keeps folders and settings apart', () => {
    const notices = new SettingNotices();
    expect(notices.fresh('/w', 'pathMappings', [])).toBe(true);
    expect(notices.fresh('/v', 'pathMappings', [])).toBe(true);
    expect(notices.fresh('/w', 'commandPrefix', [])).toBe(true);
  });
});
