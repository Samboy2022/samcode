/** File-type helpers for `read` ([S08] §2): images, PDFs, notebooks, binary detection. */

export const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

/** Providers cap images at about 5 MB. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const MAGIC: [string, number[]][] = [
  ['PNG image', [0x89, 0x50, 0x4e, 0x47]],
  ['JPEG image', [0xff, 0xd8, 0xff]],
  ['GIF image', [0x47, 0x49, 0x46, 0x38]],
  ['PDF document', [0x25, 0x50, 0x44, 0x46]],
  ['ZIP archive (or .docx/.xlsx/.jar)', [0x50, 0x4b, 0x03, 0x04]],
  ['gzip archive', [0x1f, 0x8b]],
  ['ELF executable', [0x7f, 0x45, 0x4c, 0x46]],
  ['Mach-O executable', [0xcf, 0xfa, 0xed, 0xfe]],
  ['Mach-O executable', [0xca, 0xfe, 0xba, 0xbe]],
  ['Windows executable', [0x4d, 0x5a]],
  ['WebAssembly module', [0x00, 0x61, 0x73, 0x6d]],
  ['SQLite database', [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]],
  ['WOFF font', [0x77, 0x4f, 0x46, 0x46]],
  ['WOFF2 font', [0x77, 0x4f, 0x46, 0x32]],
];

/** Text if there is no NUL byte and few control characters in the first 8 KB. */
export function isBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8192);
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i] as number;
    if (b === 0) return true;
    if (b < 7 || (b > 14 && b < 32 && b !== 27)) control++;
  }
  return n > 0 && control / n > 0.1;
}

export function describeBinary(bytes: Uint8Array): string {
  for (const [name, sig] of MAGIC) if (sig.every((b, i) => bytes[i] === b)) return name;
  return 'binary data';
}

interface NotebookCell {
  cell_type?: string;
  source?: string | string[];
  outputs?: { text?: string | string[]; data?: Record<string, string | string[]>; output_type?: string }[];
}

const joinText = (t: string | string[] | undefined) => (Array.isArray(t) ? t.join('') : (t ?? ''));

/** `.ipynb` → readable text: each cell with its type, source and text outputs. */
export function notebookToText(json: string): string {
  const nb = JSON.parse(json) as { cells?: NotebookCell[] };
  const out: string[] = [];
  (nb.cells ?? []).forEach((cell, i) => {
    out.push(`# %% Cell ${i + 1} [${cell.cell_type ?? 'unknown'}]`, joinText(cell.source).replace(/\n$/, ''));
    for (const o of cell.outputs ?? []) {
      const text = o.text !== undefined ? joinText(o.text) : joinText(o.data?.['text/plain']);
      if (text.trim() !== '') out.push('# Output:', text.replace(/\n$/, ''));
      else if (o.data && Object.keys(o.data).some((k) => k.startsWith('image/'))) out.push('# Output: [image]');
    }
  });
  return out.join('\n');
}

export const MAX_PDF_PAGES = 50;

/** PDF pages `first`..`first+count-1` (1-based) as text; `unpdf` is loaded only here. */
export async function pdfToText(
  bytes: Uint8Array,
  first: number,
  count: number,
): Promise<{ text: string; pages: number }> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(doc, { mergePages: false });
  const pages = text.length;
  const slice = text.slice(first - 1, first - 1 + count);
  const body = slice.map((t, i) => `--- Page ${first + i} ---\n${t.trim()}`).join('\n\n');
  return { text: body, pages };
}
