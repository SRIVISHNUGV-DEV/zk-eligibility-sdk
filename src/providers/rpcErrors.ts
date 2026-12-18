const ARCHIVE_PATTERNS = [
  "missing trie node",
  "historical state",
  "state is not available",
  "state not available",
  "no state available",
  "archive",
  "pruned",
];

export function isArchiveStateError(err: unknown): boolean {
  const msg = String((err as any)?.message || err).toLowerCase();
  return ARCHIVE_PATTERNS.some((p) => msg.includes(p));
}

export function archiveStateError(label: string, err: unknown): Error {
  return new Error(
    `RPC_ERROR: failed to fetch ${label}: historical state unavailable; ` +
      `this lookup requires archive state access on the RPC plan ` +
      `(${String((err as any)?.message || err)})`
  );
}
