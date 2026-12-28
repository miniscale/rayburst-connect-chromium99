import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing';
import {
  loadSnapshot,
  loadDesktopMemory,
  rememberDesktop,
  saveSnapshot,
  updateMediaSettings,
  updateSettings,
  saveConnectionConfig,
} from '@/lib/storage';
import { createDefaultSnapshot, parseMediaSettings } from '@/lib/schema';
beforeEach(() => fakeBrowser.reset());
describe('media settings ownership', () => {
  it('reads the entire snapshot in one browser call', async () => {
    const get = vi.spyOn(browser.storage.local, 'get');
    try {
      expect(await loadSnapshot()).toEqual(createDefaultSnapshot());
      expect(get).toHaveBeenCalledTimes(1);
    } finally {
      get.mockRestore();
    }
  });

  it('retries the same desktop identity after a failed write', async () => {
    const desktop = { product: 'rayburst', version: '4.1.1', protocol: 3 } as const;
    const set = vi.spyOn(browser.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
    try {
      await expect(rememberDesktop(desktop)).rejects.toThrow('quota');
      await rememberDesktop(desktop);
      expect((await loadDesktopMemory()).desktop).toEqual(desktop);
    } finally {
      set.mockRestore();
    }
  });

  it('retains concurrent edits across independent settings writers', async () => {
    await saveSnapshot(createDefaultSnapshot());
    await Promise.all([
      updateSettings({ enabled: false }),
      updateMediaSettings({ newestFirst: true }),
      updateMediaSettings({ quickDownload: false }),
    ]);
    const value = await loadSnapshot();
    expect(value.settings.enabled).toBe(false);
    expect(value.settings.mediaDiscovery).toMatchObject({
      newestFirst: true,
      quickDownload: false,
    });
  });
  it('resets only media defaults and preserves connection and interception', async () => {
    await saveConnectionConfig({ host: '127.0.0.1', port: 29999, secret: 'test-key' });
    await updateSettings({ enabled: false });
    await updateMediaSettings({ enabled: false, excludedHosts: ['example.com'] });
    await updateMediaSettings(parseMediaSettings({}));
    const value = await loadSnapshot();
    expect(value.connection).toEqual({ host: '127.0.0.1', port: 29999, secret: 'test-key' });
    expect(value.settings.enabled).toBe(false);
    expect(value.settings.mediaDiscovery).toEqual(parseMediaSettings({}));
  });
});
