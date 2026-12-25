# Enrolment is stored, and work in a course joins it

Which courses a learner has joined is a table of its own, `enrolments`: learner, course, when they joined, and when they left or null. It is not worked out from progress. Learners join and leave by themselves, and leaving takes nothing away. Whoever saves evidence or a draft in a course has joined it, in the same transaction.

## Why it is stored

[ADR 0005](0005-progress-keyed-by-step-id-status-derived-on-read.md) works every status out on reading, because a stored one goes wrong when the content changes. Enrolment is no such status. It is something the learner says, and progress cannot say it for them:

- **Joining comes before the first step.** Somebody who has joined three courses and begun one would have one.
- **Leaving comes after steps that stay.** Without a row of its own, leaving would have to delete progress, or could not be seen.
- **An admin may assign or close courses later.** Who did that, and until when, is about the enrolment and not about a step. Such columns can be added to this table.

## The rules

- **One row for each learner and course.** Joining again clears `left_at` and keeps `joined_at`, so "since when" is the first time, and a course left by mistake comes back as it was. Doing either twice changes nothing.
- **Joining needs the course in the catalog, leaving does not.** The row of a course that has left the catalog stays, is shown nowhere, and counts again if the course returns.
- **Only work joins by itself, looking does not.** A link straight to a lesson opens for everybody who is signed in. The first evidence or draft that is accepted there joins the course.

## When enrolment and progress disagree

| | What it means |
| --- | --- |
| Joined, no progress | Not started. |
| Progress, `left_at` is set | They left. The work is kept, and their course page still counts it. |
| Progress newer than `left_at`, or without a row | They work in it, so they have joined. |

The app writes none of the third kind. The version before this table does, after [going back](../OPERATIONS.md#go-back) to it. The migration has run by then and does not run again, so the app looks for such rows whenever it starts, and makes them good before it answers anybody. Whoever reads the table can then trust `left_at IS NULL` and need not look at progress.

The migration enrols everybody who had progress or a draft, at the earliest time in their progress, drafts and check attempts. That can be later than the day they began: progress keeps when a step was last changed, not when it was started.

## What pages can read

- **The course page and Home:** `joinedAt`, in `CourseOverview.progress` and in each `CourseSummary`. Null means not joined, whether never or no longer. A visitor who is signed out gets no `progress` at all, and so no enrolment.
- **All courses of a learner** (the page of all courses, Home): `LearningStore.enrolments` gives them in one read, however many there are. `Learning.home` lists the whole catalog and says of each course whether it is joined, so either page can divide them. `Learning.courses` answers the page of all courses with one such read, in `CourseListing.progress`, which is null for a visitor who is signed out.
- **Admins:** the table itself has when somebody joined and whether and when they left, for every learner. The key begins with the learner, so `0006_enrolments_by_course.ts` adds the index for the pages that ask by course. Admins read it through `LearnerReports`, and change nothing.

## Considered options

- **Worked out from progress**, with a list of courses that are hidden. It is a second table all the same, and cannot say that somebody joined and has not begun.
- **A log of joining and leaving.** It would answer how often somebody came back, which nobody asks. The one row answers everything the pages show.
- **Refusing work in a course that is not joined.** Every link to a lesson would need a step in between, and a draft saved in an open tab after leaving in another would be lost.
- **A trigger that enrols on every write.** It would catch the version before as well, but a migration may put no trigger on a table that exists ([the rule](../OPERATIONS.md#migrations)).
