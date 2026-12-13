// Getting a claim's documents out of the app: copies in the Downloads folder, and
// opening one in the browser.

import { writable } from 'svelte/store';
import { apiClient } from '$lib/api/client';
import { getDocumentUrl } from './insurance-claims';
import { isTauri } from './settings';
import { success, error as showError } from './toast';
import type { ClaimDocument } from '../types/insurance';

export interface SavedCopy {
  path: string;
  filename: string;
}

/** Copies saved to Downloads since the app opened, by document id. */
export const savedCopies = writable<Record<string, SavedCopy>>({});

/** The desktop app can point at a file in its folder; a browser tab cannot. */
export function canShowInFolder(): boolean {
  return isTauri();
}

export const SHOW_IN_FOLDER_LABEL =
  typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
    ? 'Show in Finder'
    : 'Show in folder';

export async function showInFolder(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
    await revealItemInDir(paths);
  } catch (e) {
    showError('Could not open the Downloads folder');
    console.error('Failed to show a saved document:', e);
  }
}

/**
 * Save a copy of each document in the Downloads folder. The backend makes the copy:
 * it runs on this computer, and the app's own window cannot download a file the way
 * a browser does.
 */
export async function saveToDownloads(claimId: string, documents: ClaimDocument[]): Promise<void> {
  const saved: SavedCopy[] = [];
  let failure: unknown = null;
  for (const document of documents) {
    try {
      const copy = (await apiClient.post(
        `/api/insurance-claims/${claimId}/documents/${document.id}/save`,
        {}
      )) as SavedCopy;
      saved.push(copy);
      savedCopies.update((copies) => ({ ...copies, [document.id]: copy }));
    } catch (e) {
      failure = e;
    }
  }

  if (saved.length > 0) {
    const paths = saved.map((copy) => copy.path);
    success(
      saved.length === 1 ? 'Saved to Downloads' : `${saved.length} documents saved to Downloads`,
      undefined,
      canShowInFolder()
        ? { label: SHOW_IN_FOLDER_LABEL, run: () => void showInFolder(paths) }
        : undefined
    );
  }
  if (failure) {
    const reason = failure instanceof Error ? `: ${failure.message}` : '';
    const missed = documents.length - saved.length;
    showError(
      documents.length === 1
        ? `Could not save to Downloads${reason}`
        : `${missed} of ${documents.length} documents could not be saved${reason}`
    );
  }
}

/** Open a document outside the app, in the default browser. */
export async function openInBrowser(claimId: string, document: ClaimDocument): Promise<void> {
  const url = getDocumentUrl(claimId, document.id);
  try {
    if (isTauri()) {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  } catch (e) {
    showError('Could not open the document');
    console.error('Failed to open a document:', e);
  }
}
