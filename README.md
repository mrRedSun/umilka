# umilka: directions for the new interface

Three clickable prototypes of the same five screens with the same real content: home, course, explainer,
exercise and quiz. Each direction has its own layout idea, type, colour and way of moving. They are
design studies: plain HTML, CSS and JavaScript, no framework, nothing loaded from the network.

| | Open | Overview | Wide screens | Film |
| --- | --- | --- | --- | --- |
| A, Stack | `a/index.html` | `a.png` | `a-wide.png` | `a.webm` |
| B, Buffer | `b/index.html` | `b.png` | `b-wide.png` | `b.webm` |
| C, Sampler | `c/index.html` | `c.png` | `c-wide.png` | `c.webm` |
| C2, Sampler that reads at a glance | `c2/index.html` | `c2.png` | `c2-wide.png` | `c2.webm` |

`screens/` has every screen at 390, 1440 and 1920 px, light and dark; C2 also at 820, 1280 and 2560.

**Trying them.** The black bar on top belongs to the prototype. It switches screens, theme, Vim mode, calm
motion and the loading state. "Type the fix" writes the right answer into the editor. The shortest tour:
open Exercise, press Check and watch it fail, press "Type the fix", Check again, Next step, answer the quiz.
Ctrl K opens the palette, Ctrl Enter runs, Ctrl Shift Enter checks. `#exercise?bare=1` hides the bar.

The editor is an imitation with a small set of Vim commands. The real one stays CodeMirror 6.

## A. Stack

*Feels like working through a pile of thick paper on a well-lit desk.*

**Idea.** A step is a sheet with real thickness. Finished steps stand as labelled spines on the left, coming
ones on the right, so progress is a place and not a bar. Checks are pegs that drop into sockets.

**Type.** Instrument Sans for everything you read, JetBrains Mono for code.

**Motion.** Things have weight. Keys travel 3 to 5 px when pressed. A peg that passes drops in; one that fails
knocks on the rim and rests beside its socket. Going on closes the sheet like a door into a spine while the
next one arrives.

| What | How long | Easing |
| --- | --- | --- |
| Hover, press, focus | 120 to 200 ms | `cubic-bezier(.2,.8,.2,1)` |
| Pegs, menus, switches | 220 to 420 ms, settling | spring written as CSS `linear()` |
| Sheet to spine, next step | 340 ms | `cubic-bezier(.3,.9,.25,1)`, View Transition |
| Theme | 420 ms | light spreads like a lamp, `cubic-bezier(.4,.1,.2,1)` |
| Lesson finish | about 1.2 s | six sheets square up, land once, the triangle springs into the mark |

| Contrast | Light | Dark |
| --- | --- | --- |
| Text on sheet | `#13201e` on `#ffffff`, 16.8 | `#e8efed` on `#1e2527`, 13.3 |
| Quiet text on sheet | `#4b5b5a`, 7.1 | `#a3b2b0`, 7.1 |
| Quiet text on desk | on `#d5dcdf`, 5.1 | on `#0b0f10`, 8.8 |
| Accent on sheet | `#00705a`, 6.1 | `#5ecbb0`, 7.9 |
| Failure on sheet | `#ad3414`, 6.4 | `#ffa287`, 8.0 |

**Widths.** 390: tabs for task, code and checks, with the pile's edges on top. 820: task and checks above the
code. 1280 and 1440: two columns, spines on both sides. 1920: three columns, checks get their own; the course
overview moves beside the lessons and home adds "After this". 2560: the same columns with larger type.

**Building it.** The closest of the three to what shadcn gives you: Button, Tabs, Dialog, Dropdown Menu,
Tooltip, Switch, Command, Resizable, Toast, with new tokens and shadows. The stack is one component around the
step route. Its spines are links with `view-transition-name`. All of it is CSS and the Web Animations API.

**Risks.** Sheets, shadows and rounded corners are the most familiar language here, so it is the easiest to
water down until it looks like any other app. Lessons with more than about nine steps need narrower spines.
Six named elements in one View Transition need testing on slow phones.

## B. Buffer

*Feels like your own Neovim, if it had been drawn by a type designer.*

**Idea.** The whole site is a tiled editor from edge to edge. Steps are buffer tabs, checks are a quickfix
list with dot leaders, the course is a fuzzy picker with a preview, home is a buffer whose relative line
numbers say how far away each lesson is. Flat colour, square corners, no shadows, no pictures.

**Type.** Four voices of Monaspace: Neon for code, Argon for reading, Xenon for headings, Radon for hints and
answers, which read as handwritten comments. The light theme is green-bar printer paper.

**Motion.** Almost everything moves in steps, like a terminal redrawing. One thing is smooth: a cursor that
travels through the whole interface. It walks down the checks and, when one fails, flies to the line of code
that explains it. Its four corners follow separately, so a long jump leaves a short smear.

| What | How long | Easing |
| --- | --- | --- |
| Hover, press | 100 ms | colour only |
| Menus, dialogs, text appearing | 160 to 220 ms | `steps()` |
| The cursor | about 150 to 250 ms by distance | exponential, front corners 16 ms, back corners 42 ms |
| Status line turning green | 280 ms | `cubic-bezier(.1,.9,.2,1)` |
| Pages, theme | 200 and 320 ms | redrawn line by line, `steps()` |
| Lesson finish | about 0.7 s | the triangle runs in from the edge, in character cells |

| Contrast | Light | Dark |
| --- | --- | --- |
| Text on pane | `#0f3238` on `#eff5ea`, 12.3 | `#dce9e4` on `#0d242b`, 12.9 |
| Quiet text on pane | `#40595a`, 6.8 | `#94b0ae`, 7.0 |
| Cursor colour on pane | `#a43400`, 6.2 | `#ffa764`, 8.4 |
| Text on main button | `#ffffff` on `#a43400`, 6.8 | `#2a1204` on `#ffa764`, 9.2 |
| Text on pass | `#ffffff` on `#0a6a52`, 6.6 | `#06231a` on `#76dcae`, 10.0 |
| Failure on its tint | `#b00f3a` on `#f7d9dc`, 5.3 | `#ff8b9b` on `#47212e`, 6.2 |

**Widths.** 390: one buffer name, tabs for the panes. 820: task above, editor and results below. 1280 and
1440: task beside the editor, results under it, the lesson list in two columns. 1920 and 2560: results move
to a third pane, the lesson list has three columns, home shows the whole course as cells.

**Building it.** Resizable, Command, Dialog, Dropdown Menu and Tooltip fit, but nearly every shadcn style is
removed, so you own the look. The cursor is about 45 lines of plain JavaScript in one fixed SVG and only runs
while it moves. In CodeMirror the hand-over needs the caret's position from `coordsAtPos`.

**Risks.** It is a niche taste: anyone who does not live in a terminal may find it cold, and "flat and
monospace" can read as unfinished, which is the complaint that started this. Monospace prose takes more
room and tires the eye sooner in long explanations.

## C. Sampler

*Feels like stitching your way through a course, in thread, on a very loud cloth.*

**Idea.** The risk of the three. The course is an embroidery sampler: every step is two columns of cross
stitch, every module has its own pattern, and what you have not done yet is the printed chart waiting for
thread. One flat field of colour carries the state: marigold is what you are working on, green is finished.

**Type.** Mona Sans stretched wide and heavy for headings, normal for reading; Mona Sans Mono for code;
Handjet, a pixel face with diamond dots, for numbers.

**Motion.** Thread. A passing check is sewn from left to right. A failing one holds two stitches, the rest
come loose and drop, and a thread end is left hanging. On a pass the field turns green stitch by stitch,
starting at the button. Pages are pulled along like cloth. A sentence in the explainer throws a thread to the
code it talks about.

| What | How long | Easing |
| --- | --- | --- |
| Hover, press | 140 to 280 ms | small tug past the end, CSS `linear()` |
| One check | 170 to 210 ms | stitch by stitch, 70 ms each |
| Field turning green | 460 ms, 340 in the quiz | from the button outwards |
| Next step, pages | 360 ms | `cubic-bezier(.7,0,.15,1)`, View Transition |
| Theme | 460 ms | across the cloth on the bias |
| Lesson finish | about 1.2 s | the mark is sewn, the triangle arrives on its thread, a hem runs along the bottom |

| Contrast | Light | Dark |
| --- | --- | --- |
| Text on cloth | `#1a1740` on `#ffffff`, 16.9 | `#f3f0ff` on `#14122b`, 16.3 |
| Quiet text on cloth | `#57546f`, 7.2 | `#b3add6`, 8.6 |
| Text on field | `#1a1740` on `#ffc21a`, 10.5 | `#f8f6ff` on `#332c86`, 10.6 |
| Text on finished field | on `#77dbb7`, 10.2 | on `#0f5f4b`, 7.1 |
| Failure on field | `#a3122c`, 4.8 | `#ff9fab`, 5.9 |

**Widths.** 390: tabs for task, code and checks, the pattern folds to half its length. 820: task and checks
side by side above the code. 1280 and 1440: code left, field right, output under the code. 1920 and 2560:
output becomes its own column. The pattern always runs from edge to edge, so stitches grow with the window.

**Building it.** Controls are shadcn components with new styles. The cloth is not: about 200 lines of canvas
code for patterns, strips, the colour wave and falling stitches. Each canvas needs a text equivalent beside
it, a redraw on theme change and resize, and nothing on the server, so the first paint shows the chart late
unless it is also drawn as SVG.

**Risks.** Loud. A saturated panel beside your code for an hour may tire you, though the editor itself stays
on plain white or indigo. The metaphor needs new patterns for each new course. It is the most code to keep.

## C2. Sampler, second version

*The same thread and colour, in the order people work: read, write, see the result.*

C was liked but hard to read: big type and pattern everywhere, nothing labelled, the task far from the
buttons. C2 was built as plain boxes and words first, looked at blurred, and only then given colour.

**One frame for every lesson step.** Text is always left, work beside it, the way on in the bottom bar. Output
has its own column from 1600 px and sits under the editor below that. The lesson's name opens its steps.

**Colour means state.** Gold is what you work on, green is done, red failed, each with an icon and a word. It is
loud in one place: the Continue card, the bar with Run and Check, the chosen answer, or the bottom bar once the
step is done. In the dark theme the gold field is indigo, as in C.

**Type.** Three sizes: body 16 to 18 px, area heading 21 to 24, page title 32 to 40. Code 15 to 17.

### Before and after

Left C, right C2, at 1440 px.

| Screen | What changed |
| --- | --- |
| Home | One card says what Continue continues, with kind, step, lesson and "4 of 6 steps done". Up next and the course are quiet lists. The pattern is gone. |
| Course | A table of modules and lessons with columns that line up, instead of lessons side by side joined by curves. The list of modules stays in view from 1280 px. |
| Explainer | The text moved from the far right to the left and is one list. "More to explore" is closed. The thread to the code stayed. |
| Exercise | Task and Checks have names. Run and Check stand together under the editor. A check that has not run says "Not run"; a failed one opens to expected and what came. |
| Quiz | Answers are full-width rows with a letter and a border instead of 150 px numbers. The explanation opens inside the chosen answer. |

![Home](screens/compare/home.png)
![Course](screens/compare/course.png)
![Explainer](screens/compare/explainer.png)
![Exercise](screens/compare/exercise.png)
![Quiz](screens/compare/quiz.png)

### Blurred by 8 px, at 1440

![All five screens blurred](screens/compare/blurred.png)

### Motion

| What | How long |
| --- | --- |
| A check passes: a seam is sewn under its row | 170 ms |
| A check fails: its stitches fall | 480 ms |
| Green spreads from the button into the bottom bar | 480 ms |
| Thread from a sentence to its place in the code | 240 ms |
| Lesson finish: the mark is sewn | about 0.8 s |

Calm motion replaces all of it with a short fade.

### Where it leaves the issue's rules

- The seam under a passed check and the sewn mark at the finish are stitches outside the one progress bar. Both
  were on the list of things to keep, and both have the words beside them.
- An explainer on a narrow screen shows intro, example, output, then the explained parts, because the parts talk
  about the example. That is also the order in the course file.
- At 820 px the exercise text and the task stand side by side, at about 47 characters a line instead of 50.
- On a phone the hints stay with the checks, after the output.
- Home shows the learner's own code beside Continue from 761 px. It is a reminder, not a fourth area.
- In "Up next" the first row is a step and the others are lessons, because only the current lesson has steps left.

### What the layout needs from the course format

The prototype shows these; `docs/COURSE-FORMAT.md` does not have them yet. All are optional, so today's courses
stay valid.

1. **Task apart from the text around it.** A `## Task` heading in `instructions.md`: everything before it is text,
   everything after is the task. Without it the whole file goes under Task.
2. **What a sentence explains.** A way to tie a list item to a piece of the example, such as
   `- [println!]{code="println!"} is a macro`. Without it the item has no thread.
3. **Which example a part belongs to.** Some explainers have two or more runnable examples. A name on the fence and
   on the part that talks about it. Without it the work area shows the nearest example above.
4. **Minutes for a step.** Only lessons have `minutes`. "Up next" shows 3 min for the quiz as an assumption. Either an
   optional `minutes` in `step.yaml`, or an estimate from the kind of step.
5. **A heading for code in a quiz question,** such as "The fib you just wrote". Without it: "The program".

Counts, module totals and states can be worked out from what the files already hold.

### Checked

`tools/rules.mjs c2` measures 23 screens and states at 390, 820, 1280, 1440, 1920 and 2560 px, light and dark: 276
in all. It checks text sizes, exactly one filled button, an icon and a word on every state, a count beside
stitches, lines of at most 78 characters, nothing cut off or overlapping, AA contrast and 44 px targets on the phone.
`tools/verify.mjs c2` plays the lesson by keyboard alone and `tools/audit.mjs c2` covers a 640 by 400 window, which is
what 1280 by 800 becomes at 200 % zoom. Not checked: a screen reader, Firefox, Safari, and real people.

## The same in all three

- **Checking** can be interrupted: typing drops the run at once, pressing Check again starts over.
- **Calm version.** With `prefers-reduced-motion`, or "Calm" in the bar, nothing travels. States change at once.
- **Idle pages are still.** Nothing loops except the short compiling indicator and loading placeholders.
- **Splits** between instructions, editor and output can be dragged, moved with arrow keys, and reset with a
  double click.
- **Sizes** are written in rem and the root size grows gently with the window, from 100 % to 140 %.
- **Lesson sources** are one quiet line; "What changed" opens the full details in place.
- **Vim mode** is in Settings, behind the profile menu.

## What building takes

- **shadcn on Base UI.** Base UI is shadcn's default since July 2026. The components named above all have a
  Base UI version. Command and Resizable were not tried here.
- **Motion** (MIT, checked at version 15.0.3) is not used and not needed by any direction. If you want it for
  gestures or shared layouts, its docs give about 33 kB for the `motion` component, just over 5 kB for `m`
  with LazyMotion plus 24 kB for `domAnimation`, and 3.3 kB for the mini `useAnimate`.
- **Strict CSP.** The prototypes run with `style-src-attr 'none'`. Values that change are custom properties
  set through the DOM. In React this means no `style` prop in anything the server renders. Base UI, Motion and
  CodeMirror set styles in the browser; check each one against your policy, as some add `<style>` elements
  that need the nonce.
- **View Transitions** carry the page and step changes. A browser without them changes at once.

## Fonts

All are under the SIL Open Font License 1.1, taken from the official releases. The licences are in `fonts/`.
The embedded files are subsets with Latin letters only, 49 to 74 kB per direction. Mona Sans and Monaspace reserve
their names, so a changed file must not carry them: the subsets are renamed inside, and the CSS uses neutral
family names. For the real app, serve the official WOFF2 files unchanged and this does not matter.

## Checked

- `tools/audit.mjs`: no sideways scroll, text contrast at AA, 44 px touch targets on the phone. Five screens,
  both themes, at 390, 640 by 400 (1280 by 800 at 200 % zoom), 820, 1280, 1440, 1920 and 2560 px.
- `tools/verify.mjs`: the whole path by keyboard, interrupted checks, reduced motion, a home page that stays still,
  splits by mouse and keys, visible focus, and no errors, CSP reports or network requests.
- By eye: every screen at each width in at least one theme, and at 390, 1440 and 1920 in both.
- **Not checked:** Firefox, Safari, real phones, screen readers, and the real CodeMirror.

## Recommendation among the first three: A, Stack

A answers the complaint most directly. The motion is not decoration on top of a page, it is how the page
works: the check lands, the sheet closes, the next one is there. It is calm enough for an hour of
work, and it stays closest to shadcn, so more of the effort goes into finish than into upkeep.

Take two things from B with it. The course page with a filter you can type into straight away is better than
A's. So is sending the eye to the failing line.

C is the one people would remember. Choose it if you want umilka to have a face of its own and accept the
extra drawing code. B is the one a Neovim user may love at first sight; I would not make it the only face of
a site that was just called barebones.

## Rebuilding

`node tools/build.mjs [a b c c2]` puts `src/` and `fonts/` together. The other tools need `PLAYWRIGHT_CORE` set to an
installed `playwright-core`: `shot.mjs`, `states.mjs`, `rules.mjs`, `look.mjs`, `stills.mjs`, `overview.mjs`, `film.mjs`. Films
also need `ffmpeg`. `tools/fetch-fonts.sh` and `tools/subset.py` rebuild the fonts.
