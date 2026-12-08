interface RestorableDownload {
  state: string;
  paused?: boolean;
  canResume: boolean;
}

interface RestoreDownloads {
  search: (query: { id: number }) => Promise<RestorableDownload[]>;
  resume: (id: number) => Promise<void>;
}

/** Filename release may not emit onChanged in older Chromium. Poll until ready. */
export async function restoreBrowserDownload(
  downloads: RestoreDownloads,
  id: number,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const [item] = await downloads.search({ id });
      if (!item || item.state === 'complete') return;
      if (item.state === 'in_progress' && item.paused === false) return;
      if (item.canResume) {
        await downloads.resume(id);
        return;
      }
      if (item.state !== 'in_progress') return;
    } catch (error) {
      lastError = error;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  throw lastError ?? new Error('Browser download did not become resumable after filename release');
}
