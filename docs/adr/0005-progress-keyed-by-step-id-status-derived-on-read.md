# Progress is keyed by step id and every status is derived on read

Progress is one row per learner, course id and step id, holding the step kind's own state and the time the step was first completed. Nothing about content is stored with it, and no status, tally or resume point is stored at all: each is computed on read from the row and the current content. Each step kind defines a fingerprint over only the content that decides completion. A step completed under an older fingerprint shows as Outdated and still counts as done. Step ids are authored and permanent; a removed step is retired in the committed course lock and its id can never be reused.

We chose this over storing statuses (which content edits would silently invalidate) and over an append-only evidence log folded on read (unbounded growth, and every read refolds history) because it never takes earned progress away over an edit the learner did not cause, needs no data migration when content changes, and keeps one write per learner action.

## Consequences

- Step kind state schemas must stay backward-decodable; an undecodable row reads as the kind's initial state and is logged.
- Ids are never renamed. A better slug means retiring the old step and adding a new one.
