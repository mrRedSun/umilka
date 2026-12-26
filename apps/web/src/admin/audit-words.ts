/** The audit log's own words, for people. */
import { AuditAction, type AuditSummary } from "@workspace/app"

const actions: Readonly<Record<AuditAction, string>> = {
  "sign-in": "Signed in",
  "sign-in-failed": "Sign-in refused",
  "sign-out": "Signed out",
  "password-changed": "Password changed",
  "password-reset": "Password set with a reset link",
  "totp-enabled": "Two-step sign-in turned on",
  "totp-disabled": "Two-step sign-in turned off",
  "identity-linked": "Single sign-on linked",
  "identity-unlinked": "Single sign-on unlinked",
  "invite-created": "Invite made",
  "invite-accepted": "Account made from an invite",
  "invite-revoked": "Invite revoked",
  "reset-created": "Reset link made",
  "user-disabled": "Account disabled",
  "user-enabled": "Account enabled",
  "role-changed": "Role changed",
  "setup-completed": "First account made",
}

const details: Readonly<Record<string, string>> = {
  "method password": "with a password",
  "method oidc": "with single sign-on",
  "role admin": "for an admin",
  "role user": "for a learner",
  "role-changed role admin": "now an admin",
  "role-changed role user": "now a learner",
  "reason password": "wrong name or password",
  "reason code": "wrong code",
  "reason changed": "the account changed meanwhile",
  "reason identity": "not a linked account",
  "by owner": "on the server's command line",
  "sessions others": "other sessions ended",
  "sessions all": "all sessions ended",
}

/** The action by this name, or none. */
export const actionIn = (name: unknown): AuditAction | undefined =>
  AuditAction.literals.find((action) => action === name)
/** For a list to choose from. */
export const allActions = Object.entries(actions)

const wordsOf: Readonly<Record<string, string>> = actions
export const actionWords = (action: string): string => wordsOf[action] ?? action
export const detailWords = ({ action, detail }: AuditSummary): string =>
  Object.entries(detail)
    .map(([key, value]) => `${key} ${value}`)
    .map((words) => details[`${action} ${words}`] ?? details[words] ?? words)
    .join(", ")
