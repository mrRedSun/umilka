/** Schema failures in words an author can act on. */
import { SchemaIssue } from "effect"

export interface Failure {
  readonly path: ReadonlyArray<PropertyKey>
  readonly kind: "missing" | "unexpected" | "invalid"
  readonly message: string
  /** Counted from the start of the string at `path`, when the decoder knows it. */
  readonly line?: number
}

const format = SchemaIssue.makeFormatterDefault()

const annotation = (issue: SchemaIssue.Issue, key: "message" | "line"): unknown =>
  "annotations" in issue ? issue.annotations?.[key] : undefined

/** A better sentence than the pattern itself for the ids of the content model. */
const idMessage = (path: ReadonlyArray<PropertyKey>): string | null => {
  if (path.at(-2) === "starter" || path.at(-2) === "solution") {
    return "not an allowed source path: use snake_case names such as main.rs"
  }
  if (path.at(-1) !== "id" && path.at(-2) !== "steps" && path.at(-2) !== "answer") return null
  return path.includes("options") || path.at(-2) === "answer"
    ? "not an option id: use 1 to 16 of a-z and 0-9"
    : "not a valid id: use lower-case words joined by hyphens, at most 64 characters"
}

export const failures = (issue: SchemaIssue.Issue): ReadonlyArray<Failure> => {
  const walk = (
    node: SchemaIssue.Issue,
    path: ReadonlyArray<PropertyKey>,
    override: string | null,
  ): ReadonlyArray<Failure> => {
    const leaf = (kind: Failure["kind"], message: string, line?: unknown): ReadonlyArray<Failure> => [
      typeof line === "number" ? { path, kind, message, line } : { path, kind, message },
    ]
    switch (node._tag) {
      case "Pointer":
        return walk(node.issue, [...path, ...node.path], override)
      case "Encoding":
        return walk(node.issue, path, override)
      case "Filter": {
        const { message: own, expected } = node.filter.annotations ?? {}
        const described = typeof expected === "string" ? `expected ${expected}` : null
        const message = typeof own === "string" ? own : (idMessage(path) ?? override ?? described)
        return walk(node.issue, path, message)
      }
      case "Composite":
        return node.issues.flatMap((inner) => walk(inner, path, override))
      case "AnyOf": {
        if (node.issues.length > 0) return node.issues.flatMap((inner) => walk(inner, path, override))
        const message = format(node)
        return leaf("invalid", message.includes("{") ? "this matches no allowed form: check its `type`" : message)
      }
      case "MissingKey":
        return leaf("missing", "missing")
      case "UnexpectedKey":
        return leaf("unexpected", "unknown")
      default: {
        const own = annotation(node, "message")
        return leaf("invalid", typeof own === "string" ? own : (override ?? format(node)), annotation(node, "line"))
      }
    }
  }
  return walk(issue, [], null)
}

/** `questions[1].options[0].id` */
export const keyPath = (path: ReadonlyArray<PropertyKey>): string =>
  path.map((key, index) => (typeof key === "number" ? `[${key}]` : `${index === 0 ? "" : "."}${String(key)}`)).join("")
