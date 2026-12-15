// The repository the site links to. The Pages workflow sets PUBLIC_REPO_URL
// from the repository it runs in, so a fork links to itself.
export const REPO_URL: string = import.meta.env.PUBLIC_REPO_URL ?? 'https://github.com/khrtz/diver';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const CHANGELOG_URL = `${REPO_URL}/releases`;
export const ISSUES_URL = `${REPO_URL}/issues`;
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
export const BUILD_URL = `${REPO_URL}#build-from-source`;

/** Base path of the site with a trailing slash, e.g. "/diver/". */
export const BASE: string = import.meta.env.BASE_URL.replace(/\/?$/, '/');
