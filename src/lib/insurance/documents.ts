// Claim documents: what they are called in the app, and which one the next step needs.

import type { ClaimDocument, DocumentType, InsuranceClaim } from '../../types/insurance';
import type { NextStep } from './claim-progress';

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  receipt: 'Receipt',
  eob: 'EOB',
  other: 'Other',
};

/** "212 KB", "1.4 MB" */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type DocumentKind = 'pdf' | 'image' | 'other';

/** How a document can be shown in the app. */
export function documentKind(document: ClaimDocument): DocumentKind {
  if (document.mime_type === 'application/pdf') return 'pdf';
  if (document.mime_type.startsWith('image/')) return 'image';
  return 'other';
}

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  pdf: 'PDF',
  image: 'Image',
  other: 'File',
};

/** The day a document was added, as a local date: "2026-12-04". */
export function uploadedOn(document: ClaimDocument): string {
  const added = new Date(document.uploaded_at);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${added.getFullYear()}-${pad(added.getMonth() + 1)}-${pad(added.getDate())}`;
}

/** The plan a document was filed against, by the name the claim knows it by. */
export function documentPlanName(
  claim: InsuranceClaim,
  document: ClaimDocument
): string | undefined {
  if (!document.related_plan_id) return undefined;
  return claim.submissions.find((s) => s.plan_id === document.related_plan_id)?.plan_snapshot.name;
}

/**
 * A short name for each document, by id: "Receipt", "EOB · Blue Cross", and the file
 * name for anything else. Documents that would share a name are numbered.
 */
export function documentLabels(claim: InsuranceClaim): Record<string, string> {
  const base = claim.documents.map((document) => {
    if (document.document_type === 'other') {
      return document.original_filename.replace(/\.[^.]+$/, '') || document.original_filename;
    }
    const plan = document.document_type === 'eob' ? documentPlanName(claim, document) : undefined;
    return [DOCUMENT_TYPE_LABELS[document.document_type], plan].filter(Boolean).join(' · ');
  });
  const labels: Record<string, string> = {};
  const seen: Record<string, number> = {};
  claim.documents.forEach((document, index) => {
    const label = base[index];
    const total = base.filter((other) => other === label).length;
    seen[label] = (seen[label] ?? 0) + 1;
    labels[document.id] = total > 1 ? `${label} ${seen[label]}` : label;
  });
  return labels;
}

export interface DocumentToSend {
  document: ClaimDocument;
  /** How the next step refers to it: "the receipt", "the EOB" */
  name: string;
}

/**
 * The document a submission needs attached, when the claim has it: the receipt for
 * the first plan, and for a later plan the explanation of benefits from the plan before.
 */
export function documentToSend(
  claim: InsuranceClaim,
  next: NextStep | null
): DocumentToSend | null {
  if (next?.kind !== 'submit') return null;
  if (next.index === 0) {
    const receipt = claim.documents.find((d) => d.document_type === 'receipt');
    return receipt ? { document: receipt, name: 'the receipt' } : null;
  }
  const previous = claim.submissions[next.index - 1];
  const eobs = claim.documents.filter((d) => d.document_type === 'eob');
  const eob =
    eobs.find((d) => d.related_plan_id === previous.plan_id) ??
    // Filed without saying which plan it came from: the only one is the one
    (eobs.length === 1 && !eobs[0].related_plan_id ? eobs[0] : undefined);
  return eob ? { document: eob, name: 'the EOB' } : null;
}
