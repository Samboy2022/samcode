/** A `ToolContext` on a temp project with a real (in-memory-only) session. */

import { SessionManager } from '../../src/session/manager.js';
import type { Session } from '../../src/session/session.js';
import type { ToolContext } from '../../src/tool/types.js';
import { tempProject } from '../fixtures.js';

export function toolEnv(files: Record<string, string> = {}) {
  const project = tempProject(files);
  const session: Session = new SessionManager({
    dir: tempProject().path('sessions'),
    cwd: project.dir,
    samcodeVersion: 't',
  }).create({
    agent: 'build',
    model: 'mock/m',
  });
  const output: string[] = [];
  const ctx: ToolContext = {
    session,
    cwd: project.dir,
    signal: new AbortController().signal,
    onOutput: (c) => output.push(c),
    ask: async () => '',
  };
  return { project, session, ctx, output };
}

/** Minimal valid one-page-per-string PDF (text drawn with Helvetica), offsets computed. */
export function makePdf(pages: string[]): Buffer {
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  const font = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    );
    objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** 1×1 transparent PNG. */
export const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
