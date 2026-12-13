import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import DocumentViewer from './DocumentViewer.svelte';
import type { ClaimDocument, InsuranceClaim } from '../../types/insurance';

const mocks = vi.hoisted(() => ({
  saveToDownloads: vi.fn().mockResolvedValue(undefined),
  openInBrowser: vi.fn(),
}));

vi.mock('../../stores/claim-documents', () => ({
  saveToDownloads: mocks.saveToDownloads,
  openInBrowser: mocks.openInBrowser,
}));
vi.mock('../../stores/insurance-claims', () => ({
  getDocumentUrl: (claimId: string, documentId: string) =>
    `/api/insurance-claims/${claimId}/documents/${documentId}`,
}));

const documents: ClaimDocument[] = [
  {
    id: 'receipt',
    filename: 'r.pdf',
    original_filename: 'riverside-physio-dec-3.pdf',
    document_type: 'receipt',
    mime_type: 'application/pdf',
    size_bytes: 10,
    uploaded_at: '2026-12-04T15:00:00.000Z',
  },
  {
    id: 'eob',
    filename: 'e.pdf',
    original_filename: 'bluecross-eob-dec-8.pdf',
    document_type: 'eob',
    related_plan_id: 'plan-blue',
    mime_type: 'application/pdf',
    size_bytes: 10,
    uploaded_at: '2026-12-08T15:00:00.000Z',
  },
  {
    id: 'note',
    filename: 'n.jpg',
    original_filename: 'referral-note.jpg',
    document_type: 'other',
    mime_type: 'image/jpeg',
    size_bytes: 10,
    uploaded_at: '2026-12-04T15:00:00.000Z',
  },
];

const claim: InsuranceClaim = {
  id: 'c31',
  claim_number: 31,
  family_member_id: 'fm',
  family_member_name: 'Sam',
  category_id: 'physio',
  category_name: 'Physiotherapy',
  service_date: '2026-12-03',
  total_amount: 9000,
  status: 'in_progress',
  documents,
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

// The tab for a document carries its file name too, so the frame is found by its tag
function pdfFrame(): HTMLIFrameElement {
  const frame = document.querySelector('iframe');
  if (!frame) throw new Error('No PDF frame on screen');
  return frame;
}

describe('DocumentViewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('has a tab for each document on the claim', async () => {
    const select = vi.fn();
    render(DocumentViewer, { props: { claim, documentId: 'eob' }, events: { select } });

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Receipt',
      'EOB · Blue Cross',
      'referral-note',
    ]);
    expect(screen.getByRole('tab', { name: 'EOB · Blue Cross' })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await fireEvent.click(screen.getByRole('tab', { name: 'referral-note' }));
    expect((select.mock.calls[0] as unknown as [CustomEvent<string>])[0].detail).toBe('note');
  });

  it('shows a PDF in a frame, without the browser viewer’s own toolbar', () => {
    render(DocumentViewer, { props: { claim, documentId: 'eob' } });

    const frame = pdfFrame();
    expect(frame).toHaveAttribute('title', 'bluecross-eob-dec-8.pdf');
    expect(frame).toHaveAttribute(
      'src',
      '/api/insurance-claims/c31/documents/eob#toolbar=0&navpanes=0'
    );
    expect(frame).toHaveStyle({ width: '100%' });
  });

  it('shows an image as an image', () => {
    render(DocumentViewer, { props: { claim, documentId: 'note' } });

    const image = screen.getByAltText('referral-note.jpg');
    expect(image.tagName).toBe('IMG');
    expect(image).toHaveAttribute('src', '/api/insurance-claims/c31/documents/note');
  });

  it('zooms by widening the page, and starts over for another document', async () => {
    const { rerender } = render(DocumentViewer, { props: { claim, documentId: 'note' } });
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });

    await fireEvent.click(zoomIn);
    await fireEvent.click(zoomIn);
    expect(screen.getByAltText('referral-note.jpg')).toHaveStyle({ width: '150%' });
    expect(screen.getByRole('button', { name: 'Zoom 150%, fit to width' })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'Zoom 150%, fit to width' }));
    expect(screen.getByAltText('referral-note.jpg')).toHaveStyle({ width: '100%' });

    for (let i = 0; i < 5; i++) await fireEvent.click(zoomOut);
    expect(screen.getByAltText('referral-note.jpg')).toHaveStyle({ width: '50%' });
    expect(zoomOut).toBeDisabled();

    await rerender({ claim, documentId: 'eob' });
    expect(pdfFrame()).toHaveStyle({ width: '100%' });
  });

  it('says so when an image cannot be loaded, and still offers the download', async () => {
    render(DocumentViewer, { props: { claim, documentId: 'note' } });

    await fireEvent.error(screen.getByAltText('referral-note.jpg'));

    expect(screen.getByText('This document could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Zoom' })).not.toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: 'Download it' }));
    expect(mocks.saveToDownloads).toHaveBeenCalledWith('c31', [documents[2]]);
  });

  it('goes back with the Back button, the close button and Escape', async () => {
    const close = vi.fn();
    render(DocumentViewer, { props: { claim, documentId: 'eob' }, events: { close } });

    await fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Close document' }));
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(3);
  });

  it('leaves Escape to a dialog that is open', async () => {
    const close = vi.fn();
    render(DocumentViewer, { props: { claim, documentId: 'eob' }, events: { close } });
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    dialog.remove();
  });

  it('downloads and opens the document on screen', async () => {
    render(DocumentViewer, { props: { claim, documentId: 'eob' } });

    await fireEvent.click(screen.getByRole('button', { name: 'Download this document' }));
    expect(mocks.saveToDownloads).toHaveBeenCalledWith('c31', [documents[1]]);
    await fireEvent.click(
      screen.getByRole('button', { name: 'Open this document in your browser' })
    );
    expect(mocks.openInBrowser).toHaveBeenCalledWith('c31', documents[1]);
  });
});
