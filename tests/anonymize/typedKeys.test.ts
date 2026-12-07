import { describe, expect, it } from 'vitest';
import { applyKeys } from '../../scripts/typedKeys';

// The anonymizer's hidden prompt (scripts/anonymize.mjs): a date of birth
// typed as DD/MM/YYYY or DDMMYYYY, with whichever Backspace the terminal sends.

/** Feed chunks one after another, as the terminal delivers them. */
function typeChunks(...chunks: string[]) {
  let value = '';
  for (const chunk of chunks) {
    const keys = applyKeys(value, chunk);
    value = keys.value;
    if (keys.done) return { value, done: true };
  }
  return { value, done: false };
}

describe('applyKeys', () => {
  it.each(['20/10/1990', '20101990'])('keeps %s as typed', (dob) => {
    expect(typeChunks(...dob, '\r')).toEqual({ value: dob, done: true });
  });

  it.each([
    ['0x7f', '\u007f'],
    ['0x08', '\b'],
  ])('Backspace sent as %s deletes a character', (_, backspace) => {
    expect(typeChunks(...'20/11', backspace, ...'0/1990', '\r').value).toBe(
      '20/10/1990',
    );
    expect(applyKeys('', backspace).value).toBe('');
  });

  it('takes a whole paste or a fast burst in one chunk, ending at Enter', () => {
    expect(typeChunks('20/10/1990\r\n')).toEqual({
      value: '20/10/1990',
      done: true,
    });
  });

  it('drops arrow keys and bracketed-paste markers', () => {
    expect(
      typeChunks('\u001b[200~20/10/1990\u001b[201~', '\u001b[D\u001b[3~'),
    ).toEqual({ value: '20/10/1990', done: false });
  });

  it('reports Ctrl-C', () => {
    expect(applyKeys('20', '\u0003')).toEqual({
      value: '20',
      done: true,
      interrupted: true,
    });
  });
});
