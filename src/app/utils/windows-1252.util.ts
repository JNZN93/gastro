/**
 * Kodiert Text als Windows-1252 („ANSI“).
 *
 * orgaMAX liest Import-Dateien in diesem Format. Bei UTF-8 werden Artikelnummern mit
 * Umlaut oder ß nicht erkannt. Der Browser kann mit TextEncoder nur UTF-8 schreiben.
 */

/** Zeichen, deren Windows-1252-Byte (0x80–0x9F) vom Unicode-Wert abweicht */
const SPECIAL_BYTES: ReadonlyMap<string, number> = new Map([
  ['€', 0x80], ['‚', 0x82], ['ƒ', 0x83], ['„', 0x84], ['…', 0x85], ['†', 0x86], ['‡', 0x87],
  ['ˆ', 0x88], ['‰', 0x89], ['Š', 0x8a], ['‹', 0x8b], ['Œ', 0x8c], ['Ž', 0x8e],
  ['‘', 0x91], ['’', 0x92], ['“', 0x93], ['”', 0x94], ['•', 0x95], ['–', 0x96], ['—', 0x97],
  ['˜', 0x98], ['™', 0x99], ['š', 0x9a], ['›', 0x9b], ['œ', 0x9c], ['ž', 0x9e], ['Ÿ', 0x9f],
]);

/** Zeichen, die es in Windows-1252 nicht gibt, werden zu „?“ */
export function encodeWindows1252(text: string): Uint8Array<ArrayBuffer> {
  // NFC: ein aus Buchstabe und Punkten zusammengesetztes ü wird zu einem einzelnen Zeichen
  return Uint8Array.from(Array.from(text.normalize('NFC')), char => {
    const code = char.codePointAt(0)!;
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) {
      return code;
    }
    return SPECIAL_BYTES.get(char) ?? '?'.charCodeAt(0);
  });
}
