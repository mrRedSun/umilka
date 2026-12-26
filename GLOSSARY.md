# Learning platform

A self-hosted platform where invited learners work through courses on programming
technologies, writing and running code in the browser.

## Content

**Technology**:
Something the platform teaches, such as Rust. It decides how learner code is checked and run, and how its code blocks are written.
_Avoid_: language, track, stack

**Course**:
An ordered set of modules teaching one technology, with a version, a summary and attribution.
_Avoid_: class, curriculum

**Module**:
One topic area of a course, such as Ownership, made of ordered lessons.
_Avoid_: chapter, unit, section, day

**Lesson**:
One sitting of 10 to 30 minutes with stated objectives, made of ordered steps.
_Avoid_: page, slide, segment

**Step**:
The unit a learner completes. Every step has exactly one step kind.
_Avoid_: item, task, card

**Practice step**:
A step the learner has to do: an exercise or a quiz. Most of every lesson is practice steps.
_Avoid_: activity, interactive step

**Step kind**:
The type of a step: explainer, exercise or quiz. A step kind defines what the learner sees, what they can do, and when the step is complete.
_Avoid_: step type, widget

**Explainer**:
A step of prose with code blocks, callouts and diagrams, complete when the learner continues past it.
_Avoid_: slide, article, reading

**Exercise**:
A step where the learner changes starter files until every check passes.
_Avoid_: challenge, assignment, problem, kata

**Quiz**:
A step of questions graded on the server, complete when every question has been answered correctly.
_Avoid_: test, assessment

**Question**:
One item of a quiz: single choice, multiple choice, does it compile, or predict the output. Each has an explanation shown after a correct answer.
_Avoid_: quiz item

**Code block**:
A program shown inside a step. It can be runnable, editable, or expected to fail to compile or to panic.
_Avoid_: snippet, playground, example

**Code link**:
A link from a step's text to one of its code blocks, or to a piece of the code in it.
_Avoid_: reference, anchor

**Task**:
The part of an exercise's instructions that says what the learner has to do. What stands before it is background.
_Avoid_: assignment, goal

**Starter**:
The files an exercise gives the learner to begin with.
_Avoid_: template, skeleton, scaffold

**Solution**:
The author's files that pass every check of an exercise.
_Avoid_: answer, reference implementation

**Hint**:
One of an exercise's progressive nudges, revealed one at a time.
_Avoid_: tip, clue

**Check**:
One automated test of a learner's submission. A visible check shows its code and failures; a hidden check shows only whether it passed.
_Avoid_: test case, assertion, grader

**Attribution**:
The record of which upstream material a course or lesson adapts, under which licence, and what changed.
_Avoid_: credits, source

**Adapted step**:
A step that reuses an upstream page's code, suggested change or distinctive example, credited to that page in its lesson's attribution. A step in doubt is adapted.
_Avoid_: imported step, borrowed step

**Original step**:
A step written for this course that shares no more with any upstream page than the subject, and so is credited to none.
_Avoid_: custom step, new step

**Change notice**:
The line on adapted code that says it came from upstream, and whether and how it was modified.
_Avoid_: provenance comment, modification header

**Course lock**:
The committed record of every step id ever published in a course, with its kind, fingerprint and whether it is retired.
_Avoid_: manifest, index

**Fingerprint**:
A digest of only the content that decides whether a step is complete. Changing a fingerprint can make completed steps Outdated; changing anything else cannot.
_Avoid_: revision, content hash, version

**Retired step**:
A step removed from a course. Its id stays in the course lock and can never be reused.
_Avoid_: deleted step, archived step

**Catalog**:
Every course the server offers, read from the course bundles at startup.
_Avoid_: content database, library

**Course bundle**:
The build output for one course: everything the server needs, already validated.
_Avoid_: export, dump

## Learning

**Learner**:
A person working through courses. Every account is a learner; some are also admins.
_Avoid_: student, user (in product text)

**Enrolment**:
That a learner has joined a course, and since when. Learners join and leave by themselves, working in a course joins it, and leaving keeps their progress and drafts.
_Avoid_: subscription, registration, membership

**Run**:
Executing code and showing its output, without grading.
_Avoid_: execute, play

**Check run**:
Grading a submission against every current check of an exercise.
_Avoid_: test run, submit, grade

**Submission**:
The learner's files at the moment they start a check run.
_Avoid_: attempt, entry

**Vim mode**:
A learner's setting that makes every code editor use Vim keys. Off until the learner turns it on.
_Avoid_: vi mode, keybindings

**Draft**:
The learner's saved, unsubmitted files for one exercise.
_Avoid_: workspace, autosave

**Evidence**:
Something a learner did that a step kind takes into account: continuing, a check run's results, an answer, a revealed hint or solution.
_Avoid_: event, action, interaction

**Progress**:
What a learner has done in one step, kept per learner, course and step id.
_Avoid_: completion record, history

**Step status**:
What a learner sees for a step: Not started, In progress, Completed, or Outdated. Always derived from progress and the current content.
_Avoid_: state

**Outdated**:
The status of a step a learner completed before its fingerprint changed. It still counts as done.
_Avoid_: stale, expired, invalidated

**Reveal**:
The learner choosing to see an exercise's solution. Recorded; it does not complete the step.
_Avoid_: give up, show answer

**Assisted completion**:
Completing an exercise after revealing its solution.
_Avoid_: cheated, partial completion

**Check ticket**:
The server's record that it prepared a check run for one learner, one exercise and one fingerprint. Check results must cite one.
_Avoid_: token, receipt

**Self-attested**:
Reported by the learner's own browser and not verified by the server. Exercise completion is self-attested; quiz completion is not.
_Avoid_: trusted, verified

**Feedback**:
What a learner says is wrong with a step, with what they had on the screen. Open until somebody who runs the server marks it as done. In the code of a quiz, `feedback` is also what an answer tells the learner.
_Avoid_: report (that is the progress of learners), bug, ticket, review

## Execution

**Sandbox**:
The isolated environment where the server compiles learner code. It never runs the programs it builds.
_Avoid_: jail (except for the per-job mechanism), container, runner

**Compile worker**:
One running compile service with its jail, usually a small VM. With a single server it can be on the app's machine. The app gives it jobs; it knows nothing of learners or of other compile workers.
_Avoid_: worker alone (the browser has Web Workers), compile server, node

**Compile job**:
One request to a compile worker to build one set of files.
_Avoid_: build, task

**Slot**:
Room for one compile job on a compile worker. A worker says how many it has.
_Avoid_: permit, thread

**Queue**:
The compile jobs that wait in the app for a slot. Learners take turns.
_Avoid_: backlog, pool (that is the compile workers)

**Artifact**:
A compiled program, identified by a digest of exactly what was compiled.
_Avoid_: binary, module, output

**Runtime**:
How one technology executes learner code for the learner: today, compiled by the sandbox and run in the learner's browser.
_Avoid_: engine, executor (for the whole), backend

## Accounts

**Development learner**:
The single stand-in learner every request acts as when the app runs without accounts. Never available in production.
_Avoid_: test user, guest, demo account

**Admin**:
A learner who can invite people, create password reset links, disable accounts and change roles, and see who has joined which course and how far they are.
_Avoid_: moderator, superuser. The owner is somebody else, see below.

**Owner**:
Whoever runs the server. Makes links and disables accounts with a command, without an account.
_Avoid_: root, superuser, operator

**One-time link**:
A link that works once and for a limited time: a setup link, an invite or a reset link.
_Avoid_: magic link, token (in product text)

**Setup link**:
The one-time link that makes the first account, an admin. The server writes it to its log while there is no admin.
_Avoid_: bootstrap link, installer

**Invite**:
A one-time link that lets one person create an account.
_Avoid_: signup link, registration

**Reset link**:
A one-time link that sets a new password for one account.
_Avoid_: recovery link

**Two-step sign-in**:
Signing in with a password and then a code from an authenticator app. "TOTP" in the code and in documents for developers.
_Avoid_: 2FA, MFA (in product text)

**Session**:
A signed-in browser, remembered with how the learner signed in: password or single sign-on.
_Avoid_: login, token

**SSO session**:
A session started by signing in through the identity provider. Admin actions can require one.
_Avoid_: OIDC login, federated session

**Linked identity**:
An identity-provider account explicitly attached to a learner's account. Never matched by email address.
_Avoid_: connected account, social login
