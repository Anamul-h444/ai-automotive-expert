export const DOCUMENT_TYPES = [
  "Owner's Manual",
  "Service Manual",
  "Maintenance Manual",
  "Parts Catalogue",
  "Technical Manual",
  "Troubleshooting Guide",
  "Wiring Diagram",
  "Other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const MAX_PDF_SIZE = 50 * 1024 * 1024;
