// The hidden prompt's key handling, apart from the terminal so a test can
// feed it bytes. Terminals disagree on Backspace (0x7f or 0x08), and arrow
// keys and a bracketed paste arrive as escape sequences: none of those may
// end up in the typed text.

/** Apply one chunk of raw terminal input to the text typed so far.
 * Returns the new text, and whether Enter or Ctrl-C ended the input. */
export function applyKeys(
  value: string,
  chunk: string,
): { value: string; done: boolean; interrupted?: boolean } {
  // Escape sequences first (arrows, Delete, the paste markers), whole.
  // eslint-disable-next-line no-control-regex -- ESC is the point
  const keys = chunk.replace(/\u001b\[[0-9;]*[~A-Za-z]/g, '');
  for (const ch of keys) {
    if (ch === '\r' || ch === '\n') return { value, done: true };
    if (ch === '\u0003') return { value, done: true, interrupted: true };
    if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
    else if (ch >= ' ') value += ch;
  }
  return { value, done: false };
}
