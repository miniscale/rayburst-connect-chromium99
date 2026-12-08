import { describe, expect, it, vi } from 'vitest';
import { restoreBrowserDownload } from '@/lib/download/restore';
import { holdChromiumDownload } from '@/lib/download/chromium-takeover';
import { DownloadOrchestrator } from '@/lib/download/orchestrator';
import { downloadDeps, downloadItem } from '../fixtures/download';

describe('browser fallback after cold startup', () => {
  it('releases the filename before trying to resume a failed handoff', async () => {
    const deps = downloadDeps();
    deps.getSettings().desktopUnavailable.action = 'browser';
    vi.mocked(deps.desktopClient.isReady).mockResolvedValue(false);
    vi.mocked(deps.desktopClient.isRunning).mockResolvedValue(false);
    const order: string[] = [];
    const suggest = vi.fn(() => {
      order.push('filename');
    });
    const errors = vi.fn();
    vi.mocked(deps.downloads.resume).mockImplementation(async () => {
      order.push('resume');
    });
    holdChromiumDownload(
      (release) => new DownloadOrchestrator(deps).handleChromiumTakeover(downloadItem(), release),
      errors,
      suggest,
    );
    await vi.waitFor(() => expect(order).toEqual(['filename', 'resume']));
    expect(errors).not.toHaveBeenCalled();
    expect(deps.downloads.cancel).not.toHaveBeenCalled();
    expect(deps.desktopClient.addDownload).not.toHaveBeenCalled();
  });

  for (const action of ['added', 'accepted', 'cancelled'] as const) {
    it(`releases the filename before cancellation after desktop ${action}`, async () => {
      const deps = downloadDeps();
      const stages: string[] = [];
      deps.onHandoffStage = (id, stage) => {
        expect(id).toBe(1);
        stages.push(stage);
      };
      vi.mocked(deps.desktopClient.addDownload).mockResolvedValue(
        action === 'added' ? { action, gid: '96c5f12091884e03' } : { action },
      );
      const order: string[] = [];
      let filenameReady!: () => void;
      const filename = new Promise<void>((resolve) => {
        filenameReady = resolve;
      });
      const suggest = vi.fn(() => {
        order.push('filename');
        filenameReady();
      });
      vi.mocked(deps.downloads.cancel).mockImplementation(async () => {
        order.push('cancel');
        // Chromium can keep cancel pending until filename selection completes.
        await filename;
      });
      const errors = vi.fn();
      holdChromiumDownload(
        (release) => new DownloadOrchestrator(deps).handleChromiumTakeover(downloadItem(), release),
        errors,
        suggest,
      );
      await vi.waitFor(() => expect(deps.downloads.erase).toHaveBeenCalledWith({ id: 1 }));
      expect(order).toEqual(['filename', 'cancel']);
      expect(stages).toEqual(['pause', 'desktop', 'request', 'send', 'cancel']);
      expect(suggest).toHaveBeenCalledTimes(1);
      expect(deps.downloads.resume).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
    });
  }

  it('restores a download that becomes resumable without a change event', async () => {
    vi.useFakeTimers();
    try {
      const downloads = {
        search: vi
          .fn()
          .mockResolvedValueOnce([{ state: 'in_progress', paused: true, canResume: false }])
          .mockResolvedValue([{ state: 'in_progress', paused: true, canResume: true }]),
        resume: vi
          .fn()
          .mockRejectedValueOnce(new Error('filename is still being finalized'))
          .mockResolvedValue(undefined),
      };
      const restored = restoreBrowserDownload(downloads, 1);
      await vi.advanceTimersByTimeAsync(300);
      await restored;
      expect(downloads.resume).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not resume a cancelled or completed download', async () => {
    const downloads = {
      search: vi
        .fn()
        .mockResolvedValue([{ state: 'interrupted', paused: false, canResume: false }]),
      resume: vi.fn(),
    };
    await restoreBrowserDownload(downloads, 1);
    downloads.search.mockResolvedValue([{ state: 'complete', paused: false, canResume: false }]);
    await restoreBrowserDownload(downloads, 1);
    expect(downloads.resume).not.toHaveBeenCalled();
  });

  it('stops waiting and reports a download that never becomes resumable', async () => {
    vi.useFakeTimers();
    try {
      const downloads = {
        search: vi
          .fn()
          .mockResolvedValue([{ state: 'in_progress', paused: true, canResume: false }]),
        resume: vi.fn(),
      };
      const failure = expect(restoreBrowserDownload(downloads, 1)).rejects.toThrow(
        'did not become resumable',
      );
      await vi.advanceTimersByTimeAsync(5_000);
      await failure;
      expect(downloads.resume).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
