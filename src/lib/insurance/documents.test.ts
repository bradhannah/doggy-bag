import { describe, it, expect } from 'vitest';
import {
  documentKind,
  documentLabels,
  documentPlanName,
  documentToSend,
  formatFileSize,
  uploadedOn,
} from './documents';
import { getNextStep } from './claim-progress';
import type { ClaimDocument, ClaimSubmission, InsuranceClaim } from '../../types/insurance';

function doc(id: string, fields: Partial<ClaimDocument> = {}): ClaimDocument {
  return {
    id,
    filename: `0031_2026-12-03_physiotherapy_${id}.pdf`,
    original_filename: `${id}.pdf`,
    document_type: 'receipt',
    mime_type: 'application/pdf',
    size_bytes: 1000,
    uploaded_at: '2026-12-04T15:00:00.000Z',
    ...fields,
  };
}

function sub(id: string, name: string, fields: Partial<ClaimSubmission> = {}): ClaimSubmission {
  return {
    id,
    plan_id: `plan-${id}`,
    plan_snapshot: { name },
    status: 'draft',
    amount_claimed: 9000,
    documents_sent: [],
    ...fields,
  };
}

function claim(documents: ClaimDocument[], submissions: ClaimSubmission[] = []): InsuranceClaim {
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
    documents,
    submissions,
    is_expected: false,
    bill_paid: true,
    created_at: '',
    updated_at: '',
  };
}

describe('file sizes', () => {
  it('reads as bytes, whole kilobytes, then megabytes', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(217_088)).toBe('212 KB');
    expect(formatFileSize(1_468_006)).toBe('1.4 MB');
  });
});

describe('how a document can be shown', () => {
  it('knows PDFs and images, and nothing else', () => {
    expect(documentKind(doc('a'))).toBe('pdf');
    expect(documentKind(doc('b', { mime_type: 'image/jpeg' }))).toBe('image');
    expect(documentKind(doc('c', { mime_type: 'application/octet-stream' }))).toBe('other');
  });
});

describe('the day a document was added', () => {
  it('is the local day, not the day in UTC', () => {
    const lateEvening = new Date(2026, 11, 4, 23, 30).toISOString();
    expect(uploadedOn(doc('a', { uploaded_at: lateEvening }))).toBe('2026-12-04');
  });
});

describe('document names', () => {
  const blue = sub('blue', 'Blue Cross');
  const north = sub('north', 'Northern Health');

  it('names a receipt, an EOB with its plan, and anything else by its file', () => {
    const c = claim(
      [
        doc('r'),
        doc('e', { document_type: 'eob', related_plan_id: 'plan-blue' }),
        doc('o', { document_type: 'other', original_filename: 'referral-note.jpg' }),
      ],
      [blue, north]
    );
    expect(documentPlanName(c, c.documents[1])).toBe('Blue Cross');
    expect(documentLabels(c)).toEqual({
      r: 'Receipt',
      e: 'EOB · Blue Cross',
      o: 'referral-note',
    });
  });

  it('leaves the plan off an EOB filed without one, or for a plan not on the claim', () => {
    const c = claim(
      [
        doc('a', { document_type: 'eob' }),
        doc('b', { document_type: 'eob', related_plan_id: 'gone' }),
      ],
      [blue]
    );
    expect(documentLabels(c)).toEqual({ a: 'EOB 1', b: 'EOB 2' });
  });

  it('numbers documents that would share a name', () => {
    const c = claim([doc('a'), doc('b'), doc('e', { document_type: 'eob' })]);
    expect(documentLabels(c)).toEqual({ a: 'Receipt 1', b: 'Receipt 2', e: 'EOB' });
  });
});

describe('the document the next submission needs', () => {
  const receipt = doc('r');
  const blueEob = doc('e', { document_type: 'eob', related_plan_id: 'plan-blue' });

  it('is the receipt for the first plan', () => {
    const c = claim(
      [blueEob, receipt],
      [sub('blue', 'Blue Cross'), sub('north', 'Northern Health')]
    );
    expect(documentToSend(c, getNextStep(c))).toEqual({ document: receipt, name: 'the receipt' });
  });

  it('is the earlier plan’s EOB for the plan after it', () => {
    const c = claim(
      [receipt, doc('x', { document_type: 'eob', related_plan_id: 'plan-other' }), blueEob],
      [
        sub('blue', 'Blue Cross', { status: 'paid', amount_reimbursed: 7200 }),
        sub('north', 'Northern Health', { amount_claimed: 1800 }),
      ]
    );
    expect(getNextStep(c)).toMatchObject({ kind: 'submit', index: 1 });
    expect(documentToSend(c, getNextStep(c))).toEqual({ document: blueEob, name: 'the EOB' });
  });

  it('takes a lone EOB that was filed without a plan', () => {
    const loose = doc('l', { document_type: 'eob' });
    const c = claim(
      [receipt, loose],
      [
        sub('blue', 'Blue Cross', { status: 'paid', amount_reimbursed: 7200 }),
        sub('north', 'Northern Health', { amount_claimed: 1800 }),
      ]
    );
    expect(documentToSend(c, getNextStep(c))?.document).toBe(loose);
  });

  it('is nothing when the claim does not have it, or the step is not a submission', () => {
    const waiting = claim([receipt], [sub('blue', 'Blue Cross', { status: 'pending' })]);
    expect(getNextStep(waiting)).toMatchObject({ kind: 'decide' });
    expect(documentToSend(waiting, getNextStep(waiting))).toBeNull();

    const noEob = claim(
      [receipt],
      [
        sub('blue', 'Blue Cross', { status: 'paid', amount_reimbursed: 7200 }),
        sub('north', 'Northern Health', { amount_claimed: 1800 }),
      ]
    );
    expect(documentToSend(noEob, getNextStep(noEob))).toBeNull();
    expect(documentToSend(claim([], [sub('blue', 'Blue Cross')]), null)).toBeNull();
  });
});
