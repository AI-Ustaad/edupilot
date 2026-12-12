import axios from 'axios';

/**
 * Public pages a logged-out visitor may stay on. Mirrors the page
 * entries of middleware.ts PUBLIC_PATHS, plus /demo (a public page
 * route that middleware does not list yet). A 401 on any of these
 * pages must never bounce the visitor to /login — that bounce made
 * the landing page unreachable for logged-out visitors, because
 * AuthProvider probes /auth/me on mount and the probe's 401 was
 * treated as an expired session.
 */
export const PUBLIC_PAGE_PATHS = [
  '/',
  '/login',
  '/signup',
  '/admissions',
  '/onboarding',
  '/callback',
  '/demo',
] as const;

/** True when `pathname` is a public page (or a sub-path of one). */
export function isPublicPagePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PUBLIC_PAGE_PATHS.some(
    (path) =>
      pathname === path ||
      (path !== '/' && pathname.startsWith(path + '/')),
  );
}

/**
 * True when a 401 should send the browser to /login.
 *
 * Never redirects:
 *  - from a public page (landing, login, signup, admissions,
 *    onboarding, callback, demo) — logged-out visitors belong there;
 *  - for the /auth/me session probe itself — AuthProvider runs it on
 *    every page, including public ones, and a 401 there simply means
 *    "not signed in", not "session expired mid-work".
 */
export function shouldRedirectToLogin(
  pathname: string | null | undefined,
  requestUrl: string | null | undefined,
): boolean {
  if (!pathname) return false;
  if (isPublicPagePath(pathname)) return false;
  if (requestUrl) {
    const requestPath = requestUrl.split(/[?#]/)[0];
    if (requestPath === '/auth/me' || requestPath.endsWith('/auth/me')) {
      return false;
    }
  }
  return true;
}

/**
 * Where a signed-in user landing on "/" belongs. Mirrors the login
 * page's resolveDestination (guest / no tenant / onboarding pending
 * → /onboarding) plus the parent role home used by the protected
 * layout and ROLE_CONFIG (parent → /parent/dashboard; student and
 * staff → /dashboard). Returns null when there is no user, meaning
 * "stay on the landing page".
 */
export function resolveAuthenticatedHome(
  user:
    | { role?: string | null; tenantId?: string | null; onboardingRequired?: boolean }
    | null
    | undefined,
): string | null {
  if (!user) return null;
  if (!user.tenantId || user.onboardingRequired || user.role === 'guest') {
    return '/onboarding';
  }
  if (user.role === 'parent') return '/parent/dashboard';
  return '/dashboard';
}

const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 15000,
});

// 🔥 PERMANENT FIX: نیٹ ورک ایررز کو ہینڈل کرنے کا انٹرسیپٹر
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // 1. اگر انٹرنیٹ کنکشن ٹوٹ جائے یا سرور جواب نہ دے
    if (!error.response) {
      console.error("[Axios] Network Error: Internet disconnected or server unreachable");
      // ایسا ایرر ریٹرن کریں جو فرنٹ اینڈ آسانی سے پڑھ سکے
      return Promise.reject({
        response: { data: { error: "Network Error. Please check your internet connection." } }
      });
    }

    // 2. اگر یوزر کا سیشن ختم ہو جائے (401 Unauthorized)
    // Public pages and the /auth/me session probe never redirect:
    // a logged-out visitor on the landing page stays on the landing.
    if (error.response.status === 401) {
      if (
        typeof window !== "undefined" &&
        shouldRedirectToLogin(window.location.pathname, error.config?.url)
      ) {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
