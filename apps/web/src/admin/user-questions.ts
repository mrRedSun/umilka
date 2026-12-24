/** What an admin is asked before something about a user changes that they would notice. */
export interface Question {
  readonly title: string
  readonly confirm: string
  /** What it does. */
  readonly children: string
}

export const toDisable = (username: string): Question => ({
  title: `Disable ${username}?`,
  confirm: "Disable",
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
  children:
    "The admin pages are closed to them at once. Invites and reset links they made stop working. Their progress is kept.",
})
