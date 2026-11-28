import type { DocType, FieldMap } from '@carbonseed/shared';

export interface ExtractionInput {
  documentId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  kind: 'electricity_bill' | 'fuel_invoice';
  /** Period the uploader said the document covers, if any (YYYY-MM-DD). */
  periodStart: string | null;
  periodEnd: string | null;
  site: { discom: string | null; consumerNumber: string | null; tariffCategory: string | null; contractDemandKva: number | null } | null;
  bytes: Uint8Array | null;
}

export interface ExtractionOutput {
  docType: DocType;
  fields: FieldMap;
  /** Per-field confidence, 0..1 */
  confidence: Record<string, number>;
  provider: string;
  notes?: string;
}

/** AI extraction provider. v1 ships only MockProvider; a real OCR/LLM provider can implement this later. */
export interface ExtractionProvider {
  readonly name: string;
  extract(input: ExtractionInput): Promise<ExtractionOutput>;
}
