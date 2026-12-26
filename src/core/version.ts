const ownScript = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute('src');

/**
 * Whether the site was updated since this page was opened. Its files have the version in their names, so
 * the parts that are only loaded when they are needed are gone by then.
 */
export async function isReplaced(own = ownScript(), load: typeof fetch = fetch): Promise<boolean> {
  if (!own) return false;
  try {
    const answer = await load('/', { cache: 'no-store' });
    const page = await answer.text();
    return answer.ok && page.includes('id="root"') && !page.includes(own);
  } catch {
    return false; // offline
  }
}
