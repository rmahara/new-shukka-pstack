// fontkit は型を持たない。テストが字形の有無を調べる最小の宣言だけを置く
declare module 'fontkit' {
  export type Font = { hasGlyphForCodePoint(codePoint: number): boolean; readonly familyName: string; readonly version: string };
  export function openSync(path: string): Font;
}
