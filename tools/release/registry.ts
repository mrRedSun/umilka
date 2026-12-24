/** A registry, and whether it shows an image to somebody who has not signed in. */

export interface Registry {
  /** ghcr.io, or localhost:<port> for a rehearsal: the only one that is spoken to without TLS. */
  readonly host: string
  /** The owner, in lower case as registries want it. */
  readonly owner: string
}

export const images = ["umilka-app", "umilka-compiler"] as const
export type Image = (typeof images)[number]

export const isLocal = ({ host }: Registry): boolean => /^localhost:\d+$/.test(host)
export const nameOf = ({ host, owner }: Registry, image: Image): string => `${host}/${owner}/${image}`

export const manifestTypes = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ")

export type Fetch = (
  url: string,
  init: { readonly headers: Record<string, string>; readonly signal: AbortSignal },
) => Promise<Response>

/**
 * What a stranger gets for `reference`, a tag or a digest, or without one for the list of tags: that tells
 * whether the package is public before it has the tag in question. Registries that hand out tokens may give one to
 * anybody, so having a token says nothing: the thing itself has to be asked for with it. Any answer that is
 * neither the thing nor a refusal is an error, because "could not tell" must not pass for "private".
 */
export const isPublic = async (
  registry: Registry,
  image: Image,
  reference?: string,
  request: Fetch = fetch,
): Promise<boolean> => {
  const get = (url: string, headers: Record<string, string> = {}) =>
    request(url, { headers, signal: AbortSignal.timeout(30_000) })
  const refused = ({ status }: Response) => status === 401 || status === 403 || status === 404
  const path = reference === undefined ? "tags/list" : `manifests/${reference}`
  const url = `${isLocal(registry) ? "http" : "https"}://${registry.host}/v2/${registry.owner}/${image}/${path}`
  const unclear = (what: string, { status }: Response) =>
    new Error(`cannot tell whether ${nameOf(registry, image)} is private: ${what} answered ${status}`)

  const first = await get(url, { accept: manifestTypes })
  if (first.ok) return true
  if (!refused(first)) throw unclear("the registry", first)
  const challenge = first.headers.get("www-authenticate") ?? ""
  if (!/^bearer /i.test(challenge)) return false
  const parameter = (name: string) => new RegExp(`${name}="([^"]*)"`, "i").exec(challenge)?.[1] ?? ""
  const service = new URLSearchParams({ service: parameter("service"), scope: parameter("scope") })
  const answer = await get(`${parameter("realm")}?${service}`)
  if (refused(answer)) return false
  if (!answer.ok) throw unclear("its token service", answer)
  const { token }: { token?: unknown } = await answer.json()
  if (typeof token !== "string") throw unclear("its token service", answer)
  const second = await get(url, { accept: manifestTypes, authorization: `Bearer ${token}` })
  if (second.ok) return true
  if (!refused(second)) throw unclear("the registry", second)
  return false
}
