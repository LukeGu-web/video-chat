/**
 * iOS moves the app to a new container (new UUID in the path) when a build is
 * installed over it. Files in Documents survive, but absolute uris stored before
 * the update point into the old container. Stored uris are rebased on load.
 */

const MARKER = '/Documents/';

/** Points a stored uri inside some Documents folder at the current Documents folder */
export function rebaseDocumentUri(storedUri: string, documentUri: string): string {
  const at = storedUri.lastIndexOf(MARKER);
  if (at < 0) return storedUri;
  const base = documentUri.endsWith('/') ? documentUri : `${documentUri}/`;
  return base + storedUri.slice(at + MARKER.length);
}
