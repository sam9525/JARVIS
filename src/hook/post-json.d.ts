export function postJson(
  url: string,
  headers: Record<string, string | undefined>,
  body: unknown,
  timeoutMs: number,
): Promise<unknown>;
