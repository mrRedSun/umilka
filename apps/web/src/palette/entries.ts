/** Everything the palette can find, for whoever is looking and wherever they are. */
import type { UseNavigateResult } from "@tanstack/react-router"
import type { CourseContents } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import {
  BookOpen,
  CodeXml,
  FileText,
  House,
  LayoutGrid,
  Library,
  ListChecks,
  LogIn,
  LogOut,
  type LucideIcon,
  Monitor,
  Moon,
  Play,
  Settings,
  ShieldCheck,
  Sun,
  Zap,
} from "lucide-react"
import type { Shortcut } from "../lib/keyboard.ts"
import type { Theme } from "../lib/theme.ts"
import type { Visitor } from "../lib/visitor.ts"
import { kindWords } from "../steps/types.ts"
import type { PageAction } from "./page-actions.ts"
import type { Group } from "./search.ts"

export interface Entry {
  readonly id: string
  readonly title: string
  /** Where it is, or what it is. */
  readonly place: string | null
  readonly icon: LucideIcon
  readonly shortcut?: Shortcut
  /** To another place, so the focus does not go back to where it was. */
  readonly leaves: boolean
  readonly run: () => void | Promise<void>
}

export interface Around {
  readonly visitor: Pick<Visitor, "learner" | "accounts" | "courses">
  readonly contents: ReadonlyArray<CourseContents>
  /** The lesson that is open. */
  readonly here: { readonly courseId?: string; readonly lessonId?: string }
  readonly actions: ReadonlyArray<PageAction>
  readonly navigate: UseNavigateResult<string>
  readonly chooseTheme: (theme: Theme) => void
  readonly signOut: () => void
  readonly startCourse: (id: CourseId) => Promise<void>
}

const kindIcons = { explainer: BookOpen, exercise: CodeXml, quiz: ListChecks } as const

const themeEntries = [
  ["light", "Light theme", Sun],
  ["dark", "Dark theme", Moon],
  ["system", "Theme of your system", Monitor],
] as const

export const groupsOf = ({
  visitor: { learner, accounts, courses },
  contents,
  here,
  actions,
  navigate,
  chooseTheme,
  signOut,
  startCourse,
}: Around): ReadonlyArray<Group<Entry>> => {
  const page = (title: string, icon: LucideIcon, run: () => Promise<void>, place: string | null = null): Entry => ({
    ...{ id: `page ${title}`, title, place, icon, leaves: true, run },
  })

  const allCourses = page("Courses", LayoutGrid, () => navigate({ to: "/courses" }))

  const lessons = contents.flatMap((course) => course.lessons.map((lesson) => ({ course, lesson })))
  const isHere = ({ course, lesson }: (typeof lessons)[number]) =>
    course.id === here.courseId && lesson.id === here.lessonId
  const stepsOf = ({ course, lesson }: (typeof lessons)[number]): ReadonlyArray<Entry> =>
    lesson.steps.map((step) => ({
      id: `step ${course.id} ${step.id}`,
      title: step.title,
      place: isHere({ course, lesson }) ? kindWords[step.kind] : lesson.title,
      icon: kindIcons[step.kind],
      leaves: true,
      run: () =>
        navigate({
          to: "/learn/$courseId/$lessonId",
          params: { courseId: course.id, lessonId: lesson.id },
          search: { step: step.id },
        }),
    }))

  return [
    {
      label: "On this page",
      entries: actions.map((action) => ({
        ...{ id: `action ${action.title}`, place: null, icon: Zap, leaves: false },
        ...action,
      })),
    },
    { label: "Steps in this lesson", entries: lessons.filter(isHere).flatMap(stepsOf) },
    {
      label: "Go to",
      entries: [
        ...(learner === null
          ? [...(accounts ? [page("Sign in", LogIn, () => navigate({ to: "/sign-in" }))] : []), allCourses]
          : [
              page("Home", House, () => navigate({ to: "/" })),
              allCourses,
              ...courses.map(({ id, title }) => ({
                ...page(
                  title,
                  Library,
                  () => navigate({ to: "/courses/$courseId", params: { courseId: id } }),
                  "Course",
                ),
                id: `course ${id}`,
              })),
              page("Settings", Settings, () => navigate({ to: "/settings" })),
              ...(learner.admin === "no"
                ? []
                : [
                    page("Users", ShieldCheck, () => navigate({ to: "/admin/users", search: {} }), "Admin"),
                    page("Course progress", ShieldCheck, () => navigate({ to: "/admin/courses" }), "Admin"),
                    page("Invites", ShieldCheck, () => navigate({ to: "/admin/invites" }), "Admin"),
                    page("Audit log", ShieldCheck, () => navigate({ to: "/admin/audit", search: {} }), "Admin"),
                  ]),
            ]),
        page("What's new", FileText, () => navigate({ to: "/changes" })),
        page("Credits and licences", FileText, () => navigate({ to: "/credits" })),
      ],
    },
    {
      label: "Start a course",
      // The page of a course has it already, and in a lesson the course has been started.
      entries: contents
        .filter(({ id, joined }) => !joined && id !== here.courseId)
        .map(({ id, title }) => ({
          ...{ id: `start ${id}`, title: "Start course", place: title, icon: Play, leaves: true },
          run: () => startCourse(id),
        })),
      onlySearched: true,
    },
    {
      label: "Lessons",
      entries: lessons.map(({ course, lesson }) => ({
        id: `lesson ${course.id} ${lesson.id}`,
        title: lesson.title,
        place: courses.length === 1 ? lesson.module : `${course.title}, ${lesson.module}`,
        icon: BookOpen,
        leaves: true,
        run: () =>
          navigate({
            to: "/learn/$courseId/$lessonId",
            params: { courseId: course.id, lessonId: lesson.id },
          }),
      })),
    },
    {
      label: "Steps in other lessons",
      entries: lessons.filter((each) => !isHere(each)).flatMap(stepsOf),
      onlySearched: true,
    },
    {
      label: "Your settings",
      entries: [
        ...themeEntries.map(([theme, title, icon]) => ({
          ...{ id: `theme ${theme}`, title, icon, place: null, leaves: false },
          run: () => chooseTheme(theme),
        })),
        ...(learner !== null && accounts
          ? [{ id: "sign out", title: "Sign out", place: null, icon: LogOut, leaves: false, run: signOut }]
          : []),
      ],
    },
  ]
}
