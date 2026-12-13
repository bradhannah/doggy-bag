import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import ClaimDocuments from './ClaimDocuments.svelte';
import type { ClaimDocument, InsuranceClaim } from '../../types/insurance';

const mocks = vi.hoisted(() => ({
  saveToDownloads: vi.fn().mockResolvedValue(undefined),
  showInFolder: vi.fn(),
  openInBrowser: vi.fn(),
  deleteDocument: vi.fn().mockResolvedValue(undefined),
  canShow: true,
}));

vi.mock('../../stores/claim-documents', async () => {
  const { writable } = await import('svelte/store');
  return {
    savedCopies: writable<Record<string, { path: string; filename: string }>>({}),
    saveToDownloads: mocks.saveToDownloads,
    showInFolder: mocks.showInFolder,
    openInBrowser: mocks.openInBrowser,
    canShowInFolder: () => mocks.canShow,
    SHOW_IN_FOLDER_LABEL: 'Show in Finder',
  };
});
vi.mock('../../stores/insurance-claims', () => ({
  deleteDocument: mocks.deleteDocument,
  uploadDocument: vi.fn(),
}));
vi.mock('../../stores/insurance-plans', async () => {
  const { readable } = await import('svelte/store');
  return { activePlans: readable([]) };
});
vi.mock('../../stores/toast', () => ({ success: vi.fn(), error: vi.fn() }));

import { savedCopies } from '../../stores/claim-documents';

const added = new Date(2026, 11, 4, 10, 0).toISOString();
const documents: ClaimDocument[] = [
  {
    id: 'receipt',
    filename: '0031_receipt.pdf',
    original_filename: 'riverside-physio-dec-3.pdf',
    document_type: 'receipt',
    mime_type: 'application/pdf',
    size_bytes: 217_088,
    uploaded_at: added,
  },
  {
    id: 'eob',
    filename: '0031_eob.pdf',
    original_filename: 'bluecross-eob-dec-8.pdf',
    document_type: 'eob',
    related_plan_id: 'plan-blue',
    mime_type: 'application/pdf',
    size_bytes: 98_304,
    uploaded_at: added,
  },
  {
    id: 'note',
    filename: '0031_other.jpg',
    original_filename: 'referral-note.jpg',
    document_type: 'other',
    mime_type: 'image/jpeg',
    size_bytes: 1_468_006,
    uploaded_at: added,
    notes: 'From Dr. Lee',
  },
];

function claim(docs: ClaimDocument[] = documents): InsuranceClaim {
  return {
    id: 'c31',
    claim_number: 31,
    family_member_id: 'fm',
    family_member_name: 'Sam',
    category_id: 'physio',
    category_name: 'Physiotherapy',
    service_date: '2026-12-03',
    total_amount: 9000,
    status: 'in_progress',
    documents: docs,
    submissions: [
      {
        id: 's1',
        plan_id: 'plan-blue',
        plan_snapshot: { name: 'Blue Cross' },
        status: 'paid',
        amount_claimed: 9000,
        amount_reimbursed: 7200,
        documents_sent: [],
      },
    ],
    is_expected: false,
    bill_paid: true,
    created_at: '',
    updated_at: '',
  };
}

function row(name: string): HTMLElement {
  return screen.getByText(name).closest('li') as HTMLElement;
}

describe('ClaimDocuments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 0, 0));
    mocks.canShow = true;
    savedCopies.set({});
    return () => vi.useRealTimers();
  });

  it('lists each document with what it is', () => {
    render(ClaimDocuments, { props: { claim: claim() } });

    expect(screen.getByRole('heading', { name: 'Documents · 3' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Documents' })).not.toHaveClass('compact');
    expect(row('riverside-physio-dec-3.pdf')).toHaveTextContent(
      'Receipt · PDF · 212 KB · added Dec 4'
    );
    expect(row('bluecross-eob-dec-8.pdf')).toHaveTextContent(
      'EOB · Blue Cross · PDF · 96 KB · added Dec 4'
    );
    expect(row('referral-note.jpg')).toHaveTextContent('Other · Image · 1.4 MB · added Dec 4');
    expect(row('referral-note.jpg')).toHaveTextContent('From Dr. Lee');
  });

  it('asks to view a document, and marks the one that is open', async () => {
    const view = vi.fn();
    render(ClaimDocuments, {
      props: { claim: claim(), openDocumentId: 'eob' },
      events: { view },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'View riverside-physio-dec-3.pdf' }));
    expect((view.mock.calls[0] as unknown as [CustomEvent<string>])[0].detail).toBe('receipt');

    // The claim is narrow beside a document, so the list tightens up
    expect(screen.getByRole('region', { name: 'Documents' })).toHaveClass('compact');
    const open = row('bluecross-eob-dec-8.pdf');
    expect(open).toHaveClass('open');
    expect(open).toHaveTextContent('Open on the left');
    expect(within(open).queryByRole('button', { name: /^View/ })).not.toBeInTheDocument();
  });

  it('saves one document, or all of them, to Downloads', async () => {
    render(ClaimDocuments, { props: { claim: claim() } });

    await fireEvent.click(screen.getByRole('button', { name: 'Download bluecross-eob-dec-8.pdf' }));
    expect(mocks.saveToDownloads).toHaveBeenLastCalledWith('c31', [documents[1]]);

    await fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    expect(mocks.saveToDownloads).toHaveBeenLastCalledWith('c31', documents);
  });

  it('says where a saved copy went and can show it', async () => {
    render(ClaimDocuments, { props: { claim: claim() } });
    savedCopies.set({ eob: { path: '/Users/me/Downloads/eob (1).pdf', filename: 'eob (1).pdf' } });

    const saved = await waitFor(() => {
      const element = row('bluecross-eob-dec-8.pdf');
      expect(element).toHaveTextContent('Saved to Downloads');
      return element;
    });
    await fireEvent.click(within(saved).getByRole('button', { name: 'Show in Finder' }));
    expect(mocks.showInFolder).toHaveBeenCalledWith(['/Users/me/Downloads/eob (1).pdf']);
    expect(row('riverside-physio-dec-3.pdf')).not.toHaveTextContent('Saved to Downloads');
  });

  it('leaves out the Finder link where a file cannot be shown', async () => {
    mocks.canShow = false;
    savedCopies.set({ eob: { path: '/tmp/eob.pdf', filename: 'eob.pdf' } });
    render(ClaimDocuments, { props: { claim: claim() } });

    expect(row('bluecross-eob-dec-8.pdf')).toHaveTextContent('Saved to Downloads');
    expect(screen.queryByRole('button', { name: 'Show in Finder' })).not.toBeInTheDocument();
  });

  it('keeps opening elsewhere and deleting in the row menu', async () => {
    const deleted = vi.fn();
    render(ClaimDocuments, { props: { claim: claim() }, events: { deleted } });

    await fireEvent.click(
      screen.getByRole('button', { name: 'More options for referral-note.jpg' })
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Open in browser' }));
    expect(mocks.openInBrowser).toHaveBeenCalledWith('c31', documents[2]);

    await fireEvent.click(
      screen.getByRole('button', { name: 'More options for referral-note.jpg' })
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    // Nothing is deleted before the confirmation
    expect(mocks.deleteDocument).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Delete "referral-note.jpg"?');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(mocks.deleteDocument).toHaveBeenCalledWith('c31', 'note'));
    await waitFor(() => expect(deleted).toHaveBeenCalledTimes(1));
  });

  it('offers only to add a document when there are none', () => {
    render(ClaimDocuments, { props: { claim: claim([]) } });

    expect(screen.getByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(screen.getByText(/Nothing attached yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add document' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download all' })).not.toBeInTheDocument();
  });
});
