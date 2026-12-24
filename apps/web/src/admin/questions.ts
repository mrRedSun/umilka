/** What an admin is asked before something changes that somebody would notice. */
import type { Question } from "../components/question.tsx"

export const toDisable = (username: string): Question => ({
  title: `Disable ${username}?`,
  confirm: "Disable",
  danger: true,
  children:
    "They are signed out everywhere and cannot sign in. Invites and reset links they made stop working. Their progress is kept.",
})

export const toMakeAdmin = (username: string): Question => ({
  title: `Make an admin of ${username}?`,
  confirm: "Make an admin",
  children: "They can invite and disable people, change roles and read the audit log. Their progress is kept.",
})

export const toMakeLearner = (username: string): Question => ({
  title: `Make a learner of ${username}?`,
  confirm: "Make a learner",
  danger: true,
  children:
    "The admin pages are closed to them at once. Invites and reset links they made stop working. Their progress is kept.",
})

export const toTurnOffCodes = (username: string): Question => ({
  title: `Turn off codes for ${username}?`,
  confirm: "Turn off codes",
  danger: true,
  children:
    "Their password alone signs them in then, so whoever knows it gets in. Do it only when they have lost their authenticator app. They can turn codes on again in their settings.",
})

export const toRevoke = (role: string): Question => ({
  title: `Revoke the invite for ${role}?`,
  confirm: "Revoke",
  danger: true,
  children: "Its link stops working at once, and it cannot be brought back. Whoever has it needs a new invite.",
})
