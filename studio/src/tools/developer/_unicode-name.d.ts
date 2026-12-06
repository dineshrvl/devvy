/** The unicode-name package ships no types. Only the functions the inspector uses are declared. */
declare module 'unicode-name' {
  export function unicodeReadableName(char: string | number): string | undefined;
  export function unicodeCorrectName(char: string | number): string | undefined;
  export function unicodeSequenceName(text: string): string | undefined;
  export function unicodeName(text: string | number): string | undefined;
  export function unicodeAliases(char: string | number): Record<string, string[]> | undefined;
  export function unicodeType(char: string | number): string | undefined;
}
