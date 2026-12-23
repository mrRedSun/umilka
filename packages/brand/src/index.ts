/**
 * The product name lives here, always in lower case. Renaming the product is: edit `name` and
 * `title`, rename the repository and the image names. The package scope (`@workspace/*`),
 * environment variables and service keys carry no product name.
 */
const name = "umilka"

export const brand = {
  name,
  /** Page title, and the accessible name of the logo. */
  title: "umilka",
  /** Session cookie. `__Host-` requires Secure, Path=/ and no Domain. */
  sessionCookie: `__Host-${name}_session`,
  /** OIDC state, nonce and PKCE verifier, sealed, 10 minutes. */
  oidcStateCookie: `__Host-${name}_oidc`,
  /** Custom header every cookie-authenticated mutation must carry (CSRF, with Sec-Fetch-Site). */
  csrfHeader: `x-${name}-request`,
  /** Whom the page was made for. A call for somebody else than the session's learner is refused. */
  learnerHeader: `x-${name}-learner`,
} as const
