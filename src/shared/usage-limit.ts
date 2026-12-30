const PREFIX = "usage_limit";
const WITH_RESET = `${PREFIX}: `;

export const USAGE_LIMIT_HEADER = "Usage limit";

export function usageLimitError(reset?: string): string {
  const trimmed = reset?.trim();
  return trimmed ? `${WITH_RESET}${trimmed}` : PREFIX;
}

export function isUsageLimit(error: string | undefined): boolean {
  return (
    error === PREFIX || (error !== undefined && error.startsWith(WITH_RESET))
  );
}

export function usageLimitReset(error: string | undefined): string | undefined {
  if (!error?.startsWith(WITH_RESET)) return undefined;
  const reset = error.slice(WITH_RESET.length).trim();
  return reset || undefined;
}
