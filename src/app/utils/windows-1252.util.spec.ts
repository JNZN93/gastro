import { encodeWindows1252 } from './windows-1252.util';

describe('encodeWindows1252', () => {
  const decode = (bytes: Uint8Array<ArrayBuffer>) => new TextDecoder('windows-1252').decode(bytes);

  it('schreibt Umlaute und ß als ein Byte, ohne Kennung am Dateianfang', () => {
    expect(Array.from(encodeWindows1252('ß;Ü'))).toEqual([0xdf, 0x3b, 0xdc]);
  });

  it('erhält Artikelnummern, führende Nullen und Zeilenumbrüche', () => {
    const csv = '025;7344\nbechsoß50;1170\ndönbox26;230\nKONRÜB001;1\narofarme\u00a0(1);2\nip7125/100;120';
    expect(decode(encodeWindows1252(csv))).toBe(csv);
  });

  it('kodiert die Sonderzeichen im Bereich 0x80 bis 0x9F', () => {
    const special = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
    expect(decode(encodeWindows1252(special))).toBe(special);
  });

  it('fasst zusammengesetzte Umlaute zusammen', () => {
    expect(Array.from(encodeWindows1252('u\u0308'))).toEqual([0xfc]);
  });

  it('ersetzt nicht darstellbare Zeichen durch ein Fragezeichen', () => {
    expect(decode(encodeWindows1252('ş😀a'))).toBe('??a');
  });
});
