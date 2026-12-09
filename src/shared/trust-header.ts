export const TRUST_HEADER = "Trust";
export const TRUST_YES = "Trust";
export const TRUST_NO = "Don't trust";

export function trustQuestion(root: string): string {
  return `Trust ${root} for Antigravity?`;
}
