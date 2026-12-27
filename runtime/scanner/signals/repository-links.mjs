/** The GitHub repository a text links to most often, 'owner/repo' in lower case. Null if none, or if two tie. */
export function mostLinkedRepository(text) {
  const counts = new Map();
  for (const [, name] of (text ?? '').toLowerCase().matchAll(/(?:github|raw\.githubusercontent)\.com\/([a-z0-9-]+\/[a-z0-9._-]+)/g)) {
    const repo = name.replace(/\.git$/, '').replace(/\.+$/, '');
    counts.set(repo, (counts.get(repo) ?? 0) + 1);
  }
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] !== second?.[1] ? first[0] : null;
}
