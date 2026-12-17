export const TAIL_BYTES: number;
export const KEEP: number;
export const HEAD_CHARS: number;
export const TAIL_CHARS: number;

export function sessionTail(home: string, id: string): Promise<string>;
