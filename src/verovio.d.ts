declare module 'verovio/wasm' {
  const createModule: () => Promise<unknown>;
  export default createModule;
}
declare module 'verovio/esm' {
  export class VerovioToolkit {
    constructor(module: unknown);
    resetXmlIdSeed(seed: number): void;
    resetOptions(): void;
    setOptions(options: Record<string, string | number | boolean>): void;
    loadData(data: string): boolean;
    renderToSVG(page: number): string;
    renderToMIDI(): string;
    renderToTimemap(options?: Record<string, boolean>): import('./scorePlayback').ScoreTimeEntry[];
    renderToExpansionMap(): Record<string, string[]>;
    getPageCount(): number;
  }
}
