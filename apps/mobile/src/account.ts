export function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => [...part][0]).join('').toUpperCase();
}

export function nameOf(userInfo: unknown): string | undefined {
  if (typeof userInfo !== 'object' || userInfo === null || !('name' in userInfo) || typeof userInfo.name !== 'string') return undefined;
  return userInfo.name.trim() || undefined;
}
