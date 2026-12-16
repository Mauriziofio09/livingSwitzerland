import { describe, expect, it } from 'vitest';
import { parseCsvLine } from '../src/lib/csv.ts';

describe('parseCsvLine', () => {
  it('splits plain fields', () => expect(parseCsvLine('a,b,,c')).toEqual(['a', 'b', '', 'c']));
  it('handles quotes, commas and doubled quotes', () =>
    expect(parseCsvLine('"Zürich HB","a, b","say ""hi"""')).toEqual(['Zürich HB', 'a, b', 'say "hi"']));
});
