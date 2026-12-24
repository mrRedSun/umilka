/** Times as text that is the same on the server and in every browser: UTC. */
export const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10)
export const utcMinute = (at: number): string => new Date(at).toISOString().slice(0, 16).replace("T", " ")
