import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import type { ClaimDocument } from '../types/insurance';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  tauri: false,
  success: vi.fn(),
  error: vi.fn(),
  revealItemInDir: vi.fn(),
  openUrl: vi.fn(),
}));

vi.mock('$lib/api/client', () => ({
  apiClient: { post: mocks.post },
  apiUrl: (path: string) => `http://localhost:4000${path}`,
}));
vi.mock('./settings', () => ({ isTauri: () => mocks.tauri }));
vi.mock('./toast', () => ({ success: mocks.success, error: mocks.error }));
vi.mock('@tauri-apps/plugin-opener', () => ({
  revealItemInDir: mocks.revealItemInDir,
  openUrl: mocks.openUrl,
}));

import { openInBrowser, savedCopies, saveToDownloads } from './claim-documents';

const doc = (id: string): ClaimDocument => ({
  id,
  filename: `stored-${id}.pdf`,
  original_filename: `${id}.pdf`,
  document_type: 'receipt',
  mime_type: 'application/pdf',
  size_bytes: 10,
  uploaded_at: '2026-12-04T15:00:00.000Z',
});

describe('saving documents to Downloads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tauri = false;
    savedCopies.set({});
    mocks.post.mockImplementation(async (path: string) => {
      const id = path.split('/').at(-2);
      return { path: `/Users/me/Downloads/${id}.pdf`, filename: `${id}.pdf` };
    });
  });

  it('asks the backend for a copy and remembers where it went', async () => {
    await saveToDownloads('c1', [doc('receipt')]);

    expect(mocks.post).toHaveBeenCalledWith('/api/insurance-claims/c1/documents/receipt/save', {});
    expect(get(savedCopies)).toEqual({
      receipt: { path: '/Users/me/Downloads/receipt.pdf', filename: 'receipt.pdf' },
    });
    // A browser tab cannot point at a file, so there is nothing to offer
    expect(mocks.success).toHaveBeenCalledWith('Saved to Downloads', undefined, undefined);
  });

  it('offers to show the file in the desktop app', async () => {
    mocks.tauri = true;
    await saveToDownloads('c1', [doc('a'), doc('b')]);

    const [message, , action] = mocks.success.mock.calls[0];
    expect(message).toBe('2 documents saved to Downloads');
    expect(action.label).toMatch(/^Show in (Finder|folder)$/);
    action.run();
    await vi.waitFor(() =>
      expect(mocks.revealItemInDir).toHaveBeenCalledWith([
        '/Users/me/Downloads/a.pdf',
        '/Users/me/Downloads/b.pdf',
      ])
    );
  });

  it('says what failed and keeps what was saved', async () => {
    mocks.post.mockImplementation(async (path: string) => {
      if (path.includes('/b/')) throw new Error('Operation not permitted');
      return { path: '/Users/me/Downloads/a.pdf', filename: 'a.pdf' };
    });

    await saveToDownloads('c1', [doc('a'), doc('b')]);

    expect(Object.keys(get(savedCopies))).toEqual(['a']);
    expect(mocks.success).toHaveBeenCalledWith('Saved to Downloads', undefined, undefined);
    expect(mocks.error).toHaveBeenCalledWith(
      '1 of 2 documents could not be saved: Operation not permitted'
    );
  });

  it('reports a single failed download plainly', async () => {
    mocks.post.mockRejectedValue(new Error('Document not found'));

    await saveToDownloads('c1', [doc('a')]);

    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledWith('Could not save to Downloads: Document not found');
  });
});

describe('opening a document outside the app', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hands the address to the default browser in the desktop app', async () => {
    mocks.tauri = true;
    await openInBrowser('c1', doc('a'));
    expect(mocks.openUrl).toHaveBeenCalledWith(
      'http://localhost:4000/api/insurance-claims/c1/documents/a'
    );
  });

  it('opens a new tab in a browser', async () => {
    mocks.tauri = false;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openInBrowser('c1', doc('a'));
    expect(open).toHaveBeenCalledWith(
      'http://localhost:4000/api/insurance-claims/c1/documents/a',
      '_blank',
      'noopener'
    );
    expect(mocks.openUrl).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
