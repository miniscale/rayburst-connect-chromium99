import { describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { createVolatileSession } from '@/lib/session-store';
import { partitionedTabCookies } from '@/lib/browser';
import { findLastIndex } from '@/shared/array';
import { anySignal } from '@/shared/abort-compat';
import { buildExtensionManifest } from '@/shared/manifest';

describe('Chromium 99 compatibility', () => {
  it('keeps the first abort reason and detaches the losing source', () => {
    const first = new AbortController();
    const second = new AbortController();
    const remove = vi.spyOn(second.signal, 'removeEventListener');
    const combined = anySignal([first.signal, second.signal]);
    const reason = new Error('cancel request');
    first.abort(reason);
    second.abort(new Error('later'));
    expect(combined.aborted).toBe(true);
    expect(combined.reason).toBe(reason);
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    remove.mockRestore();
    expect(anySignal([first.signal]).reason).toBe(reason);
    expect(anySignal([]).aborted).toBe(false);
  });
  it('installs the missing abort APIs before the HTTP dependency initializes', async () => {
    const anyDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
    const throwDescriptor = Object.getOwnPropertyDescriptor(
      AbortSignal.prototype,
      'throwIfAborted',
    );
    Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
    Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
      configurable: true,
      value: undefined,
    });
    try {
      vi.resetModules();
      await import('@/shared/abort-compat');
      const source = new AbortController();
      const combined = AbortSignal.any([source.signal]);
      source.abort('cancelled');
      expect(combined.reason).toBe('cancelled');
      expect(() => combined.throwIfAborted()).toThrow('cancelled');
    } finally {
      if (anyDescriptor) Object.defineProperty(AbortSignal, 'any', anyDescriptor);
      else Reflect.deleteProperty(AbortSignal, 'any');
      if (throwDescriptor)
        Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', throwDescriptor);
      else Reflect.deleteProperty(AbortSignal.prototype, 'throwIfAborted');
    }
  });
  it('keeps private media data isolated and returns independent copies', async () => {
    const first = createVolatileSession();
    const value = { urls: ['https://example.test/video'] };
    await first.set({ media: value });
    value.urls.push('changed');
    const read = await first.get('media');
    expect(read).toEqual({ media: { urls: ['https://example.test/video'] } });
    read.media = null;
    expect((await first.get('media')).media).not.toBeNull();
    expect(await createVolatileSession().get('media')).toEqual({});
  });
  it('does not commit an oversized media snapshot', async () => {
    const session = createVolatileSession();
    await session.set({ value: 'before' });
    await expect(session.set({ value: 'x'.repeat(11 * 1024 * 1024) })).rejects.toThrow('quota');
    expect(await session.get('value')).toEqual({ value: 'before' });
  });
  it('retains ordinary cookies without the new partition API', async () => {
    expect(browser.cookies.getPartitionKey).toBeUndefined();
    const getAll = vi.spyOn(browser.cookies, 'getAll').mockResolvedValue([] as never);
    try {
      expect(await partitionedTabCookies({ url: 'https://example.test' }, { tabId: 1 })).toEqual(
        [],
      );
      expect(getAll).toHaveBeenCalledOnce();
    } finally {
      getAll.mockRestore();
    }
  });
  it('returns the original reverse index including the no-match case', () => {
    expect(findLastIndex([1, 2, 1], (value) => value === 1)).toBe(2);
    expect(findLastIndex([1], (value) => value === 2)).toBe(-1);
    expect(findLastIndex([], () => true)).toBe(-1);
  });
  it('declares only the old Chromium download UI permission', () => {
    const manifest = buildExtensionManifest('chromium');
    expect(manifest.minimum_chrome_version).toBe('99');
    expect(manifest.permissions).not.toContain('sidePanel');
    expect(manifest).not.toHaveProperty('side_panel');
    expect(manifest.optional_permissions).toContain('downloads.shelf');
  });
});
