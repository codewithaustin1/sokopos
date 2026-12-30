export interface PrintPdfResult {
  status: 'printed' | 'fallback_download';
  error?: string;
}

function triggerPdfDownload(blob: Blob, fileName: string): void {
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
}

/**
 * Prints a generated PDF Blob directly inside a hidden same-origin iframe
 * without using window.open(). Falls back cleanly to downloading the exact
 * same PDF blob if the browser/iframe restricts embedded PDF printing.
 */
export async function printPdfBlob(params: {
  blob: Blob;
  url?: string;
  fileName: string;
}): Promise<PrintPdfResult> {
  const { blob, fileName } = params;

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { status: 'fallback_download', error: 'Browser print environment unavailable.' };
  }

  const ownsUrl = !params.url;
  const pdfUrl = params.url || URL.createObjectURL(blob);

  return new Promise<PrintPdfResult>((resolve) => {
    let settled = false;
    let cleanupTimer: number | null = null;
    let loadTimeout: number | null = null;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.title = 'SokoPoS Receipt Print Frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';

    const cleanup = () => {
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
      if (loadTimeout !== null) {
        window.clearTimeout(loadTimeout);
        loadTimeout = null;
      }
      try {
        iframe.remove();
      } catch {
        // ignore
      }
      if (ownsUrl) {
        try {
          URL.revokeObjectURL(pdfUrl);
        } catch {
          // ignore
        }
      }
    };

    const finish = (result: PrintPdfResult, delayCleanupMs: number) => {
      if (settled) return;
      settled = true;
      if (loadTimeout !== null) {
        window.clearTimeout(loadTimeout);
        loadTimeout = null;
      }
      if (result.status === 'fallback_download') {
        try {
          triggerPdfDownload(blob, fileName);
        } catch {
          // ignore download fallback failure
        }
      }
      if (delayCleanupMs <= 0) {
        cleanup();
      } else {
        cleanupTimer = window.setTimeout(cleanup, delayCleanupMs);
      }
      resolve(result);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          finish(
            { status: 'fallback_download', error: 'Print frame window unavailable.' },
            0
          );
          return;
        }
        // Small tick lets Chromium/Safari PDF viewer initialize before print()
        window.setTimeout(() => {
          try {
            win.focus();
            win.print();
            // Keep iframe & blob URL alive while native print dialog spools
            finish({ status: 'printed' }, 60_000);
          } catch (err) {
            finish(
              {
                status: 'fallback_download',
                error: err instanceof Error ? err.message : 'PDF print blocked by browser.',
              },
              0
            );
          }
        }, 180);
      } catch (err) {
        finish(
          {
            status: 'fallback_download',
            error: err instanceof Error ? err.message : 'Unable to access PDF print frame.',
          },
          0
        );
      }
    };

    iframe.onerror = () => {
      finish(
        { status: 'fallback_download', error: 'Failed to load PDF into print frame.' },
        0
      );
    };

    // Guard against browsers that never fire iframe.onload for blob: PDFs
    loadTimeout = window.setTimeout(() => {
      finish(
        { status: 'fallback_download', error: 'PDF print dialog timed out.' },
        0
      );
    }, 6000);

    try {
      iframe.src = pdfUrl;
      document.body.appendChild(iframe);
    } catch (err) {
      finish(
        {
          status: 'fallback_download',
          error: err instanceof Error ? err.message : 'Could not mount PDF print frame.',
        },
        0
      );
    }
  });
}
