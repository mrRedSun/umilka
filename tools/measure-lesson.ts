/**
 * How much the browser downloads. Build first (`pnpm build`), then:
 *
 *   node tools/measure-lesson.ts [checkout]
 *   node tools/measure-lesson.ts --check     # fails when a size is over its budget, as CI does
 *
 * "total" is every script of the browser build. "lesson" is what a lesson page loads before anything
 * lazy: the scripts its route needs by static imports, from the build itself. "styles" is the
 * stylesheet, "fonts" the files that every page asks for at once.
 */
import { readdirSync, readFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"

/**
 * In bytes as they are sent: gzip, and fonts as they are. About five percent above the sizes of the day
 * they were set. A change that needs more says why, and raises them here.
 *
 * Raised for the header (issue #62): the account menu is on every page and brings Base UI's menu, 17 kB
 * in a lesson with the header and the key of the palette. The palette's list is in "total" only.
 *
 * "styles" raised for Home and the course page (issue #63): the card, the rows, modules that open and
 * close, and the layout for high windows, 1.3 kB together. Every page has the one stylesheet.
 *
 * "styles" raised for the lesson's layout (issue #64): the frame at four widths, panels that are resized
 * and the motion of the checks are CSS, so that they need no script and no library.
 *
 * "styles" raised once more for the account and admin pages (issue #66): lists that are cards on a phone
 * and tables in a window, the way in, and pages of sections, 0.7 kB together.
 *
 * "lesson" and "styles" raised for the other steps in the frame of a lesson (issue #65): examples beside
 * their text, the thread and finding its code again after a change, answers with their states, and the end
 * of a lesson with the mark that is sewn. 6.3 kB of scripts and 1.2 kB of styles. "total" raised because the
 * account and admin pages (issue #66) and these came together: 17 kB more than with issue #64.
 *
 * "styles" raised for what admins see of who has joined what (issue #120): progress in the admin lists and
 * their navigation on a phone, under 0.1 kB, where 12 bytes were left.
 *
 * "styles", "total" and "lesson" raised for the page of all courses (issue #118): the card with its cloth, narrow and
 * wide, and a list that fills every window, 0.55 kB of styles after a look for rules that nothing uses any
 * more, which found none. The page, its patterns and "Start course" in the palette are 6.1 kB of scripts,
 * 0.9 kB of them in a lesson. By little more than is needed: the keys to the next step (issue #112) and the
 * admin pages (issue #120) had taken most of what was left.
 *
 * "total" and "styles" raised for the learner's courses on Home (issue #119): their list with progress and keys, the
 * welcome, and courses to find, 0.75 kB of scripts and 0.1 kB of styles over what was left. The cards are those
 * of the page of all courses, the list shares their rules, and a look for rules that nothing uses found none.
 *
 * "lesson" and "total" raised for the keys that scroll the text and the output from the code (issue #137), and the
 * ways between them in the palette: 0.8 kB, all of it in a lesson, where 0.3 kB were left. A look for what could go
 * first found one media query that was there twice.
 *
 * "lesson" and "total" raised for Firefox, Safari and browsers that cannot run code (issue #21): the words for
 * such a browser and the look for what it lacks, and what WebKit needs for Vim's scrolling and for a drag of
 * the line between two panels. 0.45 kB of scripts, 0.2 kB of them in a lesson, where 0.2 kB were left in each.
 *
 * "lesson" and "total" raised for a page that is left before its code has come (issue #148): 0.3 kB on every page,
 * 0.1 kB more than were left.
 *
 * "lesson" and "total" raised for Tab and screen readers in a narrow window (issue #141): the checks, the words about an
 * error and the header are put in the order one sees, 0.4 kB, where a lesson had 13 bytes left. No browser but
 * Chromium has CSS for it, and Chromium's was not enough.
 *
 * "total" raised for an editor in a part of the page that moves (issue #160): what moves around it stands still while
 * it measures. The code comes with the editor, and is 0.16 kB more than were left.
 *
 * "total", "lesson" and "styles" raised for feedback on a step (issue #165): 5.8 kB of scripts, of which a lesson loads
 * 1.5 kB at once: the button, its empty dialog, and what each part of a step says of the code and the answers in
 * it. The form, its schemas and the call come when the dialog is opened. The styles are 0.07 kB. By little more than
 * is needed.
 *
 * "styles" raised for the code on a dark page (issue #168): it has colours of its own now, where both themes shared
 * one set, and they are sent twice, for the system's choice and for the learner's. 0.23 kB, where 22 bytes were left,
 * after the look of a fold had moved here from the scripts. A look for rules that nothing uses found none.
 *
 * "total" raised for the page "What's new" (issue #170), by 0.3 kB, all of it needed: the page, its call and its
 * address. The texts come from the server. A lesson's own budget stays, because the loaders of all pages now share
 * what they do with an answer.
 *
 * "total" and "lesson" raised for an answer ticked before the page is alive (issue #187): the quiz takes over what is
 * ticked, 0.2 kB, of it 0.12 kB in a lesson, where 41 bytes and 33 bytes were left.
 *
 * "total" and "lesson" raised for cycling exercise files with F4 and Shift+F4 (issue #140): pure file cycling,
 * capture key listener, palette actions and the key list entry, 0.25 kB in a lesson and 0.38 kB in total above
 * the previous budgets (after issue #192 took the remaining room in total).
 */
const budgets = { total: 598_280, lesson: 300_600, styles: 16_700, fonts: 88_000 }

const isCheck = process.argv.includes("--check")
const checkout = resolve(process.argv.slice(2).find((each) => !each.startsWith("--")) ?? ".")
const assets = join(checkout, "apps/web/dist/client/assets")
const scripts = readdirSync(assets).filter((name) => name.endsWith(".js"))

/** `import x from"./a.js"`, `import"./a.js"` and `export … from"./a.js"`, but not `import("./a.js")`. */
const staticImports = (name: string): ReadonlyArray<string> =>
  [...readFileSync(join(assets, name), "utf8").matchAll(/(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g)].map(
    ([, found]) => found ?? "",
  )
const closure = (roots: ReadonlyArray<string>): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const visit = (name: string) => {
    if (seen.has(name)) return
    seen.add(name)
    staticImports(name).forEach(visit)
  }
  roots.forEach(visit)
  return [...seen]
}

// Start's manifest, a module in the server half, says which scripts each route begins with.
const server = join(checkout, "apps/web/dist/server/assets")
const file = readdirSync(server).find((name) => name.startsWith("_tanstack-start-manifest"))
if (file === undefined) throw new Error("no Start manifest: run pnpm build first")
const [manifest]: ReadonlyArray<() => { routes: Record<string, { preloads?: ReadonlyArray<string> }> }> = Object.values(
  await import(join(server, file)),
)
const roots = ["__root__", "/learn/$courseId/$lessonId"].flatMap(
  (id) => manifest?.().routes[id]?.preloads?.map((path) => basename(path)) ?? [],
)
if (roots.length < 2) throw new Error("the lesson route is not in the manifest")

const sizes = (names: ReadonlyArray<string>) => {
  // File by file, as they are sent.
  const files = names.map((name) => readFileSync(join(assets, name)))
  const sum = (size: (file: Buffer) => number) => files.reduce((total, file) => total + size(file), 0)
  return {
    files: names.length,
    raw: sum((file) => file.length),
    gzip: sum((file) => gzipSync(file, { level: 9 }).length),
    brotli: sum((file) => brotliCompressSync(file, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length),
  }
}
const named = (pattern: RegExp) => readdirSync(assets).filter((name) => pattern.test(name))
const preloaded = [
  ...readFileSync(join(checkout, "apps/web/src/routes/__root.tsx"), "utf8").matchAll(/(\w[\w-]*)\.woff2/g),
]
const fonts = [...new Set(preloaded.map(([, name]) => name))].flatMap((name) =>
  named(new RegExp(`^${name}-[\\w-]{8}\\.woff2$`)),
)
const measured = {
  total: sizes(scripts),
  lesson: sizes(closure([...new Set(roots)])),
  styles: sizes(named(/\.css$/)),
  fonts: sizes(fonts),
}
process.stdout.write(`${JSON.stringify(measured, null, 1)}\n`)

if (isCheck) {
  const sent: Readonly<Record<string, number>> = {
    total: measured.total.gzip,
    lesson: measured.lesson.gzip,
    styles: measured.styles.gzip,
    fonts: measured.fonts.raw,
  }
  for (const [name, budget] of Object.entries(budgets)) {
    const size = sent[name] ?? 0
    // Nothing found is a broken measurement and not a small page.
    const isWithin = size > 0 && size <= budget
    process.stdout.write(`${isWithin ? "ok  " : "OVER"} ${name}: ${size} of ${budget} bytes\n`)
    if (!isWithin) process.exitCode = 1
  }
}
