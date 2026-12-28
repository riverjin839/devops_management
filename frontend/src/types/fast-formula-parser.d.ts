// fast-formula-parser(MIT) — 패키지에 타입이 없어 쓰는 부분만 선언한다.
declare module 'fast-formula-parser' {
  export interface CellRef { sheet?: string; row: number; col: number }
  export interface RangeRef { sheet?: string; from: { row: number; col: number }; to: { row: number; col: number } }
  export interface Position { sheet: string; row: number; col: number }
  export class FormulaError extends Error {
    constructor(error: string, msg?: string, details?: unknown);
    readonly error: string;
    details?: unknown;
  }
  interface SSFStatic { format(fmt: string | number, v: unknown, opts?: { date1904?: boolean }): string }
  interface Config {
    functions?: Record<string, (...args: unknown[]) => unknown>;
    functionsNeedContext?: Record<string, (...args: unknown[]) => unknown>;
    onVariable?: (name: string, sheet: string, position: Position) => unknown;
    onCell?: (ref: CellRef) => unknown;
    onRange?: (ref: RangeRef) => unknown[][];
  }
  export default class FormulaParser {
    constructor(config?: Config);
    parse(formula: string, position: Position, allowReturnArray?: boolean): unknown;
    supportedFunctions(): string[];
    static MAX_ROW: number;
    static MAX_COLUMN: number;
    static SSF: SSFStatic;
    static FormulaError: typeof FormulaError;
  }
}
