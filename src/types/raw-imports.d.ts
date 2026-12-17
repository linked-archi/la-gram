/** A file's text, imported with `?raw`: webpack's `asset/source`; Vitest reads it so itself (WB-DD-12). */
declare module '*.css?raw' {
  const text: string;
  export default text;
}
