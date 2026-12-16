import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

/**
 * Split one CSV line into fields. Handles quoted fields with commas and doubled quotes ("").
 * GTFS files never have line breaks inside fields, so one line = one record.
 */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(field); field = ''; }
    else field += c;
  }
  out.push(field);
  return out;
}

/**
 * Stream rows of one file inside a GTFS zip, one object per row.
 * Uses the system `unzip -p`, so the big stop_times.txt is never fully in memory.
 */
export async function* readZipCsv(zipPath: string, fileName: string): AsyncGenerator<Record<string, string>> {
  const proc = spawn('unzip', ['-p', zipPath, fileName]);
  const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity });
  let header: string[] | undefined;
  for await (const raw of lines) {
    if (!raw) continue;
    const fields = parseCsvLine(raw);
    if (!header) { header = fields.map((h) => h.replace(/^\uFEFF/, '').trim()); continue; }
    const row: Record<string, string> = {};
    for (let i = 0; i < header.length; i++) row[header[i] as string] = fields[i] ?? '';
    yield row;
  }
}
