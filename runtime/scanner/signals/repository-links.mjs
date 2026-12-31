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

/** PyPI treats crewAI, crewai and Crew_AI as one name. One spelling, or one package counts twice. */
export const pypiName = (name) => name.toLowerCase().replace(/[-_.]+/g, '-');

/** 'owner/repo' in lower case if the address is on GitHub, otherwise null. */
export function repositoryOf(url) {
  const m = /(?:^|\/\/|@)(?:www\.)?github\.com[/:]([^/\s]+\/[^/\s?#]+)/i.exec(url ?? '');
  return m ? m[1].replace(/\.git$/, '').toLowerCase() : null;
}

/**
 * A registry page often still shows the address from before a rename. GitHub redirects it, so ask GitHub what it is
 * called today. `ask(name)` returns the current full name, or null.
 */
export async function currentAddress(url, fullName, ask) {
  const name = repositoryOf(url);
  if (!name || name === fullName.toLowerCase()) return url;
  return (await ask(name))?.toLowerCase() === fullName.toLowerCase() ? `https://github.com/${fullName}` : url;
}

/**
 * What a repository is called today, if none of our entries has it yet, otherwise null. A source list keeps the name from
 * before a rename, so an entry we already have can look new. `known` holds the names of all entries in lower case.
 */
export async function unlistedRepository(name, known, ask) {
  if (known.has(name.toLowerCase())) return null;
  const current = await ask(name);
  return current && !known.has(current.toLowerCase()) ? current : null;
}
