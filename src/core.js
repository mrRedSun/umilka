// Shared by all three prototypes: the real course content, a small editor with Vim keys, a grader for
// the Fibonacci exercise, and navigation. Everything visual lives in each direction's own files.
const U = (() => {
  // --- Content, from docs/PLAN.md and courses/rust/rust-fundamentals -------------------------------
  const outline = [
    ["Basics", "Hello, Rust|EXEXQ|16;Types and values|EXEXEQ|18;Arithmetic, inference and Fibonacci|EXEXGQ|30;Blocks, if and match|EXEXEXQ|22;Loops|EXEXEXQ|22;Functions and the Collatz sequence|EXEXG|28"],
    ["Compound types and references", "Arrays and tuples|EXEXQ|16;Iteration, destructuring and transposing|EXEXG|28;Shared and exclusive references|EXEXQ|16;Slices and strings|EXEXQ|16;Reference validity and geometry|EXGQ|30;Structs and enums|EXEXEX|20;Aliases, const, static and elevator events|EXEXG|28"],
    ["Patterns, traits and generics", "Matching and destructuring|EXEXEXQ|22;Let control flow and expression evaluation|EXEXG|28;Methods and traits|EXEXEXQ|22;Deriving and the logger trait|EXGQ|24;Generic functions and data|EXEXEX|20;impl Trait, dyn Trait and generic min|EXEXGQ|26"],
    ["Closures and the standard library", "Closures|EXEXGQ|26;Option, Result and String|EXEXEX|20;Vec, HashMap and the counter|EXGQ|30;Comparisons and operators|EXEXQ|16;From, Into, casting, Default and ROT13 part 1|EXEXEG|26;Read, Write and ROT13 part 2|EXG|26"],
    ["Memory management", "Program memory and ownership|EQEXEX|18;Move, Clone and Copy|EXEXQ|16;Drop and the builder type|EXGQ|30;Box, Rc, trait objects and BST part 1|EXEXEG|26;Binary search tree part 2|XGQ|27"],
    ["Borrowing and lifetimes", "Borrowing and the borrow checker|EXEXEX|20;Interior mutability and the wizard's inventory|EXGQ|30;Borrowing and functions|EXEXEXQ|22;Elision, struct lifetimes and protobuf part 1|EXEXG|23;Protobuf parsing part 2|EXG|26"],
    ["Iterators, modules and testing", "The Iterator trait|EXEXEX|20;collect and IntoIterator|EXEXQ|16;Iterator method chaining|XG|34;Modules and visibility|EXEXEX|20;Encapsulation, paths and the GUI library|EXEXG|28;Unit tests and lints|EXEXQ|16;The Luhn algorithm|XG|34"],
    ["Error handling", "Panics, Result and the try operator|EXEXEXQ|22;Error conversions and error types|EXEXEX|20;Rewriting with Result|EXGQ|30"],
  ]
  let n = 0
  const modules = outline.map(([title, list], m) => ({
    title,
    n: m + 1,
    lessons: list.split(";").map((row) => {
      const [name, steps, minutes] = row.split("|")
      n += 1
      return { n, m, title: name, steps, minutes: +minutes, exercises: [...steps].filter((s) => s === "X" || s === "G").length }
    }),
  }))
  const lessons = modules.flatMap((m) => m.lessons)
  const totalSteps = lessons.reduce((sum, l) => sum + l.steps.length, 0)

  const steps = [
    { title: "Arithmetic", kind: "Read" },
    { title: "Seconds in days", kind: "Exercise" },
    { title: "Type inference", kind: "Read" },
    { title: "One type per variable", kind: "Exercise" },
    { title: "Fibonacci", kind: "Exercise" },
    { title: "When does fib panic?", kind: "Quiz" },
  ]
  const objectives = [
    "Write a function with parameters and a return type",
    "Explain what happens when integer arithmetic overflows, and pick a wide enough type",
    "Read type inference errors and fix them",
    "Write a recursive function",
  ]
  const brief = `
    <p>The Fibonacci sequence begins with <code>[0, 1]</code>. For <code>n &gt; 1</code>, the next number is the sum of the previous two.</p>
    <p>Write a function <code>fib(n)</code> that calculates the nth Fibonacci number.</p>
    <p>Press <b>Run</b> to see what <code>main</code> prints, and <b>Check</b> to test your <code>fib</code>. Some checks are hidden: they try values you have not seen.</p>`
  const note = `Keep the <code>u32</code> types. While you work, think about this question, which the next step asks: when will this function panic?`
  const hints = [
    "Start with the base case. When <code>n</code> is 0 or 1, the answer is <code>n</code> itself.",
    "For <code>n &gt;= 2</code>, <code>fib(n)</code> is <code>fib(n - 1) + fib(n - 2)</code>: call <code>fib</code> from inside <code>fib</code>.",
  ]
  const checks = ["fib(0) is 0 and fib(1) is 1", "main prints fib(20)", "fib(1) through fib(10)", "A hidden check"]

  const attempt = `fn fib(n: u32) -> u32 {
    if n < 2 {
        // The base case.
        n
    } else {
        // The recursive case.
        fib(n - 1) + n
    }
}

fn main() {
    let n = 20;
    println!("fib({n}) = {}", fib(n));
}`
  const solution = attempt.replace("fib(n - 1) + n", "fib(n - 1) + fib(n - 2)")

  const quiz = [
    {
      kind: "Pick one",
      label: "The fib you just wrote",
      code: solution.split("\n").slice(0, 9).join("\n"),
      prompt: "<code>fib</code> returns a <code>u32</code>, whose largest value is 4,294,967,295. What is the smallest <code>n</code> for which computing <code>fib(n)</code> overflows?",
      options: ["32", "47", "48", "It never overflows; <code>u32</code> wraps around"],
      feedback: [
        "<code>fib(32)</code> is 2,178,309, far below the limit. The sequence grows fast, but not that fast.",
        "<code>fib(47)</code> is 2,971,215,073. That still fits in a <code>u32</code>.",
        "",
        "Only release builds wrap. Programs here are built like debug builds, where overflow panics.",
      ],
      answer: 2,
      explanation: "<code>fib(47)</code> is 2,971,215,073, which fits. <code>fib(48)</code> is 4,807,526,976, which does not. Programs here are built like a debug build, so the addition panics with \"attempt to add with overflow\".",
    },
    {
      kind: "Does it compile?",
      prompt: "Does this program compile?",
      code: `fn main() {\n    let x: u8 = 256;\n    println!("{x}");\n}`,
      options: ["It compiles", "It does not compile"],
      feedback: ["<code>256</code> does not fit in a <code>u8</code>, which holds 0 to 255.", ""],
      answer: 1,
      explanation: "<code>256</code> does not fit in a <code>u8</code> (0 to 255). Overflow you can see at compile time is a compile error; overflow at run time is a panic.",
    },
    {
      kind: "Predict the output",
      prompt: "What does this program print?",
      code: `fn takes_u8(x: u8) {\n    println!("{}", x + 1);\n}\n\nfn main() {\n    let x = 254;\n    takes_u8(x);\n}`,
      options: ["255", "0", "It panics"],
      feedback: [
        "",
        "That would be wrapping arithmetic. Here <code>254 + 1</code> is 255, which fits.",
        "<code>254 + 1</code> is 255, the largest <code>u8</code>, so nothing overflows.",
      ],
      answer: 0,
      explanation: "<code>x</code> is inferred to be a <code>u8</code> from its use as the argument to <code>takes_u8</code>, and 255 is the largest <code>u8</code>. Change 254 to 255 and the addition would panic.",
    },
  ]
  const vimKeys = [
    ["Ctrl+Enter", "Run, in every mode"],
    ["Ctrl+Shift+Enter", "Check"],
    ["Esc Esc Tab", "Leave the editor, from insert mode"],
    [":w", "Save now. Your code is also saved as you type."],
    ["y, d", "Copy to the clipboard too"],
    ["zo, zc", "Open and close folded lines"],
    [":noh, Ctrl+L", "Clear the search marks"],
  ]

  const attemptAt = attempt.indexOf("+ n\n") + 2

  const hello = `fn main() {\n    println!("Hello 🌍!");\n}`
  const facts = [
    ["fn", "Functions are introduced with <code>fn</code>."],
    ["main", "The <code>main</code> function is the entry point of the program."],
    ["{ }", "Blocks are delimited by curly braces like in C and C++."],
    [";", "Statements end with <code>;</code>."],
    ["println!", "<code>println</code> is a macro, indicated by the <code>!</code> in the invocation."],
    ['"Hello 🌍!"', "Rust strings are UTF-8 encoded and can contain any Unicode character."],
  ]
  const more = `<p>Rust looks a lot like other languages in the C, C++ and Java tradition. It is imperative and does not reinvent things unless it has to.</p><p><code>println!</code> is a macro because it takes a variable number of arguments, checked against the format string at compile time. A regular function cannot do that: Rust has no function overloading and no variadic functions. Otherwise you can treat it like a function call.</p>`
  const helloSteps = [
    { title: "Hello, World", kind: "Read" },
    { title: "Print two lines", kind: "Exercise" },
    { title: "Variables", kind: "Read" },
    { title: "Fix the assignment", kind: "Exercise" },
    { title: "Values", kind: "Read" },
    { title: "Types and literals", kind: "Quiz" },
  ]
  /** What the hello program prints: the first println! literal, or the compiler's complaint. */
  const printed = (code) => {
    const m = code.replace(/\/\/.*/g, "").match(/fn\s+main\s*\(\s*\)\s*\{([\s\S]*)\}\s*$/)
    if (!m) return { error: "`main` function not found", line: 0 }
    const calls = [...m[1].matchAll(/println!?\s*\(\s*"((?:[^"\\]|\\.)*)"\s*\)(;?)/g)]
    const missing = m[1].match(/println\s*\(/)
    const line = code.split("\n").findIndex((l) => l.includes("println"))
    if (missing) return { error: "cannot find function `println` in this scope", line }
    if (m[1].trim() && !calls.length) return { error: "this prototype only runs println! with one string", line: Math.max(1, line) }
    return { text: calls.map((c) => c[1]).join("\n") || "Finished. The program printed nothing." }
  }

  // Attribution, from the lessons' own files. Every page shows one line; the rest opens in place.
  const source = "https://github.com/google/comprehensive-rust"
  const link = (href, text) => `<a href="${href}" rel="noopener noreferrer" target="_blank">${text}</a>`
  const cc = link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")
  const apache = link("https://www.apache.org/licenses/LICENSE-2.0", "Apache 2.0")
  const pages = {
    2: { original: "Print two lines, and the second quiz question", list: [
      ["Hello, World", "hello-world.md", 2024, "Instructor notes condensed into learner prose."],
      ["Variables, Fix the assignment", "variables.md", 2023, "Instructor notes shortened; the suggestion to add <code>mut</code> became an exercise with its own small program."],
      ["Values, Types and literals", "values.md", 2023, "Added the pointer width on wasm32; the literal <code>123_i64</code> and the type widths became quiz questions."],
    ] },
    3: { original: "Seconds in days, and the second quiz question", list: [
      ["Arithmetic", "arithmetic.md", 2023, "The overflow suggestion from the instructor notes became a second, runnable example."],
      ["Type inference, One type per variable, When does fib panic?", "inference.md", 2023, "The compile_fail example moved from the instructor notes into the step; passing one variable to both functions became an exercise; a <code>takes_u8</code> variant became a quiz question."],
      ["Fibonacci", "exercise.md", 2023, "Added checks and hints; the panic question moved to the quiz."],
      ["Fibonacci, When does fib panic?", "solution.md", 2023, "The solution discussion became the notes shown with the solution, and the first quiz question."],
    ] },
  }
  const credits = (n) => `<aside class="cred" aria-label="Source of this lesson"><p class="cred-line"><span>Adapted from ${link(source, "Comprehensive Rust")} by Google LLC and contributors, ${cc} and ${apache}</span><button data-act="credits" aria-expanded="false">What changed</button></p>
    <div class="cred-more" inert><div><ul>${pages[n].list.map(([steps, page, year, changed]) => `<li><b>${steps}</b><span>${link(`${source}/blob/1d2c86af6591a2bc57aaabae8c193b686519344d/src/types-and-values/${page}`, page)}. Copyright ${year} Google LLC, ${cc}. ${changed}</span></li>`).join("")}<li><b>Written for this course</b><span>${pages[n].original}.</span></li></ul><p>Text is under ${cc}, code in adapted steps under ${apache}, and each file says what changed. This is an independent adaptation, not affiliated with or endorsed by Google LLC and the Comprehensive Rust contributors. The material is provided as is, without warranties; the licences say so in full.</p></div></div></aside>`

  // --- Small helpers --------------------------------------------------------------------------------
  const $ = (q, el = document) => el.querySelector(q)
  const $$ = (q, el = document) => [...el.querySelectorAll(q)]
  const root = document.documentElement
  const calm = () => root.hasAttribute("data-calm")
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

  /** Web Animations with a calm version: movement becomes a short fade, or nothing. */
  const anim = (el, frames, options) => {
    if (!el) return { finished: Promise.resolve(), cancel() {}, finish() {} }
    const o = typeof options === "number" ? { duration: options } : options
    if (calm()) return el.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 100 })
    return el.animate(frames, { fill: "backwards", easing: "cubic-bezier(.2,.8,.2,1)", ...o })
  }

  // The policy of the real app forbids style attributes, so templates use data-v-name instead.
  const vars = (el = document) => {
    for (const node of $$("[data-v]", el)) {
      for (const pair of node.dataset.v.split(";")) {
        const [k, v] = pair.split(":")
        node.style.setProperty(`--${k}`, v)
      }
    }
  }

  // --- Rust highlighting ----------------------------------------------------------------------------
  const token = /(\/\/.*)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)')|\b(fn|let|mut|if|else|match|return|for|in|while|loop|struct|enum|impl|use|pub|const|static|true|false)\b|\b(u8|u16|u32|u64|usize|i8|i16|i32|i64|f64|bool|char|str|String|Vec)\b|\b(\d[\d_]*)\b|\b([a-z_]\w*!)|\b([a-z_]\w*)(?=\()/g
  const cls = ["c", "s", "k", "t", "n", "m", "f"]
  const hl = (code) => {
    let out = ""
    let at = 0
    for (const m of code.matchAll(token)) {
      out += esc(code.slice(at, m.index))
      const i = m.slice(1).findIndex((g) => g !== undefined)
      out += `<span class="t-${cls[i]}">${esc(m[0])}</span>`
      at = m.index + m[0].length
    }
    return out + esc(code.slice(at))
  }
  const block = (code) => code.split("\n").map((l) => `<span class="ln">${hl(l) || " "}</span>`).join("")

  // --- Grading: a tiny evaluator for `if COND { A } else { B }` over u32, so typing a fix really works
  const grade = (code) => {
    const clean = code.replace(/\/\/.*/g, "")
    const lines = code.split("\n")
    const lineOf = (text) => Math.max(0, lines.findIndex((l) => l.includes(text)))
    const failed = (message, line) => ({ compile: { message, line } })
    const shape = clean.match(/fn\s+fib\s*\(\s*n\s*:\s*u32\s*\)\s*->\s*u32\s*\{\s*if\s+n\s*(<=?|==)\s*(\d+)\s*\{([^{}]*)\}\s*else\s*\{([^{}]*)\}\s*\}/)
    if (!shape) return failed("this prototype only reads the if/else shape of fib", 0)
    const parse = (source) => {
      const text = source.trim().replace(/^return\b/, "").replace(/;$/, "").trim()
      if (/^todo!/.test(text)) return () => { throw Error("not yet implemented") }
      const tokens = text.match(/fib|n|\d+|[()+*-]|\S/g) ?? []
      let i = 0
      const eat = (t) => { if (tokens[i] !== t) throw SyntaxError(text); i += 1 }
      const fit = (v) => { if (v < 0) throw Error("attempt to subtract with overflow"); if (v > 4294967295) throw Error("attempt to add with overflow"); return v }
      const atom = () => {
        const t = tokens[i]
        i += 1
        if (t === "n") return (e) => e.n
        if (/^\d+$/.test(t ?? "")) return () => +t
        if (t === "fib") { eat("("); const a = sum(); eat(")"); return (e) => e.fib(a(e)) }
        if (t === "(") { const a = sum(); eat(")"); return a }
        throw SyntaxError(text)
      }
      const product = () => { let a = atom(); while (tokens[i] === "*") { i += 1; const l = a, r = atom(); a = (e) => fit(l(e) * r(e)) } return a }
      function sum() {
        let a = product()
        while (tokens[i] === "+" || tokens[i] === "-") {
          const plus = tokens[i] === "+"
          i += 1
          const l = a, r = product()
          a = (e) => fit(plus ? l(e) + r(e) : l(e) - r(e))
        }
        return a
      }
      const result = sum()
      if (i < tokens.length) throw SyntaxError(text)
      return result
    }
    let base, rest
    for (const [source, set] of [[shape[3], (f) => (base = f)], [shape[4], (f) => (rest = f)]]) {
      try { set(parse(source)) } catch { return failed(source.trim() === "" ? "expected `u32`, found `()`" : `cannot read \`${source.trim()}\``, lineOf(source.trim().split("\n")[0])) }
    }
    const limit = +shape[2]
    const test = { "<": (v) => v < limit, "<=": (v) => v <= limit, "==": (v) => v === limit }[shape[1]]
    const seen = new Map()
    let depth = 0
    const fib = (v) => {
      if (seen.has(v)) return seen.get(v)
      if ((depth += 1) > 400) throw Error("stack overflow")
      const r = (test(v) ? base : rest)({ n: v, fib })
      depth -= 1
      seen.set(v, r)
      return r
    }
    const call = (v) => { depth = 0; try { return { value: fib(v) } } catch (e) { return { panic: e.message } } }
    const want = [0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55]
    const compare = (inputs) => {
      for (const v of inputs) {
        const got = call(v)
        const expected = v <= 10 ? want[v] : { 25: 75025, 30: 832040 }[v]
        if (got.value !== expected) return { ok: false, label: `fib(${v})`, expected: `${expected}`, got: got.panic ? `panicked: ${got.panic}` : `${got.value}` }
      }
      return { ok: true }
    }
    const main = call(20)
    const printed = main.panic ? `panicked: ${main.panic}` : `fib(20) = ${main.value}`
    const hidden = compare([25, 30])
    const results = [
      compare([0, 1]),
      printed === "fib(20) = 6765" ? { ok: true } : { ok: false, label: "Printed", expected: "fib(20) = 6765", got: printed },
      compare([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      hidden.ok ? hidden : { ok: false, hidden: true },
    ]
    const first = results.findIndex((r) => !r.ok)
    const line = !results[0].ok ? lineOf(shape[3].trim().split("\n")[0]) : lineOf(shape[4].trim().split("\n")[0])
    return { printed, panicked: Boolean(main.panic), results, first, line, passed: results.filter((r) => r.ok).length }
  }

  // --- Editor: a transparent textarea over highlighted lines ------------------------------------------
  const makeEditor = (host, { onMode = () => {}, onEdit = () => {}, code = attempt, first = 21, fold = true, at = 0 } = {}) => {
    host.classList.add("ed")
    host.innerHTML = `${fold ? `<div class="ed-fold"><span class="ed-no">1</span><span>19 lines folded</span></div>` : ""}<div class="ed-body"><div class="ed-lines" aria-hidden="true"></div><textarea aria-label="main.rs" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea><span class="ed-cursor" aria-hidden="true"></span></div>`
    const area = $("textarea", host)
    const linesEl = $(".ed-lines", host)
    const cursor = $(".ed-cursor", host)
    const s = { vim: false, mode: "standard", pending: "", cmd: null, reg: "", line: false, undo: [], redo: [], diag: null, message: "" }
    const text = () => area.value
    const pos = () => area.selectionStart
    const lineCol = (p = pos()) => { const before = text().slice(0, p).split("\n"); return [before.length - 1, before.at(-1).length] }
    const starts = () => { const out = [0]; [...text()].forEach((c, i) => c === "\n" && out.push(i + 1)); return out }
    const lineText = (l) => text().split("\n")[l] ?? ""

    const paint = () => {
      const [cl] = lineCol()
      linesEl.innerHTML = text().split("\n").map((l, i) => {
        const no = s.vim && i !== cl ? Math.abs(i - cl) : i + first
        const diag = s.diag?.line === i ? `<span class="ed-diag">${s.diag.html}</span>` : ""
        return `<div class="ed-ln${i === cl ? " is-current" : ""}${diag ? " has-diag" : ""}"><span class="ed-no">${no}</span><span class="ed-tx">${hl(l) || " "}</span>${diag}</div>`
      }).join("")
      place()
    }
    const place = () => {
      const [l, c] = lineCol()
      $$(".ed-ln", linesEl).forEach((el, i) => {
        el.classList.toggle("is-current", i === l)
        $(".ed-no", el).textContent = s.vim && i !== l ? Math.abs(i - l) : i + first
      })
      if (fold) $(".ed-fold .ed-no", host).textContent = s.vim ? l + 1 : 1
      cursor.style.setProperty("--l", l)
      cursor.style.setProperty("--c", c)
      cursor.textContent = s.vim && s.mode === "normal" && !s.pending ? (lineText(l)[c] ?? " ") : ""
      host.dataset.pending = s.pending ? "yes" : "no"
      host.dataset.mode = s.vim ? s.mode : "standard"
      onMode({ ...s, line: l + first, col: c + 1 })
    }
    const to = (p) => { const v = Math.max(0, Math.min(p, text().length)); area.setSelectionRange(v, v); place() }
    const write = (value, p, keep = true) => {
      if (keep) { s.undo.push([text(), pos()]); s.redo = [] }
      area.value = value
      area.setSelectionRange(p, p)
      s.diag = null
      s.message = ""
      paint()
      onEdit(value)
    }
    const splice = (a, b, put, p) => write(text().slice(0, a) + put + text().slice(b), p ?? a + put.length)
    const mode = (m) => { s.mode = m; s.pending = ""; area.readOnly = s.vim && m !== "insert"; place() }
    const clampCol = (l, c) => Math.min(c, Math.max(0, lineText(l).length - 1))

    const word = (c) => (c === undefined || /\s/.test(c) ? 0 : /\w/.test(c) ? 1 : 2)
    const motion = (key, p) => {
      const t = text(), st = starts(), [l, c] = lineCol(p), len = lineText(l).length
      if (key === "h" || key === "ArrowLeft") return [st[l] + Math.max(0, c - 1)]
      if (key === "l" || key === " " || key === "ArrowRight") return [st[l] + Math.min(len, c + 1)]
      if (key === "j" || key === "ArrowDown") { const d = Math.min(st.length - 1, l + 1); return [st[d] + clampCol(d, c), "line"] }
      if (key === "k" || key === "ArrowUp") { const d = Math.max(0, l - 1); return [st[d] + clampCol(d, c), "line"] }
      if (key === "0") return [st[l]]
      if (key === "^") return [st[l] + (lineText(l).match(/^\s*/)[0].length)]
      if (key === "$") return [st[l] + len]
      if (key === "G") return [st.at(-1), "line"]
      if (key === "gg") return [0, "line"]
      if (key === "w") { let i = p; const k = word(t[i]); if (k) while (word(t[i]) === k) i += 1; while (i < t.length && !word(t[i])) i += 1; return [i] }
      if (key === "e") { let i = p + 1; while (i < t.length && !word(t[i])) i += 1; const k = word(t[i]); while (word(t[i + 1]) === k) i += 1; return [i, "to"] }
      if (key === "b") { let i = p - 1; while (i > 0 && !word(t[i])) i -= 1; const k = word(t[i]); while (i > 0 && word(t[i - 1]) === k) i -= 1; return [Math.max(0, i)] }
      return null
    }
    const deleteLines = (a, b, change) => {
      const all = text().split("\n")
      s.reg = `${all.slice(a, b + 1).join("\n")}\n`
      s.line = true
      if (change) { const indent = all[a].match(/^\s*/)[0]; all.splice(a, b - a + 1, indent); const value = all.join("\n"); write(value, starts()[a] + indent.length); return }
      all.splice(a, b - a + 1)
      const value = all.join("\n")
      write(value, 0)
      const at = Math.min(a, all.length - 1)
      to(starts()[at] + (lineText(at).match(/^\s*/)[0].length))
    }
    const operate = (op, a, b) => {
      if (a > b) [a, b] = [b, a]
      s.reg = text().slice(a, b)
      s.line = false
      if (op === "y") to(a)
      else splice(a, b, "", a)
      mode(op === "c" ? "insert" : "normal")
    }
    const normal = (key) => {
      const p = pos(), st = starts(), [l, c] = lineCol(p)
      const seq = s.pending + key
      s.pending = ""
      s.message = ""
      const op = seq[0]
      if ("dcy".includes(op) && key.length === 1) {
        if (seq === op || /^[dcy][gi]$/.test(seq)) { s.pending = seq; return place() }
        if (seq === op + op) { if (op === "y") { s.reg = `${lineText(l)}\n`; s.line = true; return place() } deleteLines(l, l, op === "c"); return mode(op === "c" ? "insert" : "normal") }
        if (seq === `${op}iw`) { const k = word(text()[p]); let a = p, b = p; while (a > st[l] && word(text()[a - 1]) === k) a -= 1; while (b < text().length && word(text()[b]) === k && text()[b] !== "\n") b += 1; return operate(op, a, b) }
        if (seq === "cw") { let i = p; const k = word(text()[p]); while (i < text().length && word(text()[i]) === k && text()[i] !== "\n") i += 1; return operate(op, p, i) }
        const m = motion(seq.slice(1), p)
        if (!m) return place()
        if (m[1] === "line") { const [l2] = lineCol(m[0]); return deleteLines(Math.min(l, l2), Math.max(l, l2), false) }
        let end = m[0] + (m[1] === "to" ? 1 : 0)
        if (seq === "dw" && lineCol(end)[0] !== l) end = st[l] + lineText(l).length
        return operate(op, p, end)
      }
      if (seq[0] === "r" && seq.length === 2) { splice(p, p + 1, key, p); return }
      if (seq === "g" || seq === "r" || seq === "z") { s.pending = seq; return place() }
      const m = motion(seq, p)
      if (m) { const [l2, c2] = lineCol(m[0]); return to(starts()[l2] + clampCol(l2, c2)) }
      const lineEnd = st[l] + lineText(l).length
      const indent = lineText(l).match(/^\s*/)[0]
      const act = {
        i: () => mode("insert"),
        a: () => { to(Math.min(lineEnd, p + 1)); mode("insert") },
        I: () => { to(st[l] + indent.length); mode("insert") },
        A: () => { to(lineEnd); mode("insert") },
        o: () => { splice(lineEnd, lineEnd, `\n${indent}`); mode("insert") },
        O: () => { splice(st[l], st[l], `${indent}\n`, st[l] + indent.length); mode("insert") },
        x: () => c < lineText(l).length && operate("d", p, p + 1),
        D: () => operate("d", p, lineEnd),
        C: () => operate("c", p, lineEnd),
        p: () => (s.line ? splice(lineEnd, lineEnd, `\n${s.reg.slice(0, -1)}`, lineEnd + 1) : splice(p + 1, p + 1, s.reg)),
        P: () => (s.line ? splice(st[l], st[l], s.reg, st[l]) : splice(p, p, s.reg)),
        u: () => { const u = s.undo.pop(); if (u) { s.redo.push([text(), p]); write(u[0], u[1], false) } else { s.message = "Already at oldest change"; place() } },
        ":": () => { s.cmd = ""; s.mode = "command"; place() },
      }[seq]
      if (act) act()
      else place()
    }
    const undoable = () => { s.undo.push([text(), pos()]); s.redo = [] }
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) return
      if (!s.vim) {
        if (e.key === "Tab" && !e.shiftKey && !s.leaving) { e.preventDefault(); undoable(); area.setRangeText("    ", pos(), area.selectionEnd, "end"); s.diag = null; paint(); onEdit(text()) }
        s.leaving = e.key === "Escape"
        return
      }
      if (s.mode === "insert") {
        if (e.key === "Escape") { e.preventDefault(); const [l, c] = lineCol(); to(starts()[l] + Math.max(0, c - 1)); mode("normal") }
        else if (e.key === "Tab") { e.preventDefault(); splice(pos(), pos(), "    ") }
        return
      }
      if (s.mode === "command") {
        e.preventDefault()
        if (e.key === "Escape") { s.cmd = null; mode("normal") }
        else if (e.key === "Backspace") { if (s.cmd === "") { s.cmd = null; mode("normal") } else { s.cmd = s.cmd.slice(0, -1); place() } }
        else if (e.key === "Enter") {
          const cmd = s.cmd
          s.cmd = null
          s.message = cmd === "w" ? `"main.rs" ${text().split("\n").length + first - 1}L written` : cmd === "" || cmd === "noh" ? "" : /^\d+$/.test(cmd) ? "" : `Not an editor command: ${cmd}`
          mode("normal")
          if (/^\d+$/.test(cmd)) to(starts()[Math.max(0, Math.min(starts().length - 1, cmd - first))])
        } else if (e.key.length === 1) { s.cmd += e.key; place() }
        return
      }
      if (e.ctrlKey && e.key === "r") { e.preventDefault(); const r = s.redo.pop(); if (r) { s.undo.push([text(), pos()]); write(r[0], r[1], false) } return }
      if (e.key === "Tab") return
      if (e.key === "Escape") { s.pending = ""; return place() }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.length === 1 || e.key.startsWith("Arrow")) { e.preventDefault(); normal(e.key) }
    })
    area.addEventListener("input", () => { s.diag = null; paint(); onEdit(text()) })
    area.addEventListener("beforeinput", () => undoable())
    document.addEventListener("selectionchange", () => document.activeElement === area && place())
    area.addEventListener("focus", () => host.classList.add("is-focused"))
    area.addEventListener("blur", () => host.classList.remove("is-focused"))
    const api = {
      area, state: s, paint,
      get code() { return text() },
      set(code, p) { undoable(); area.value = code; area.setSelectionRange(p ?? 0, p ?? 0); s.diag = null; paint(); onEdit(code) },
      put(p) { to(p) },
      diag(line, html) { s.diag = html === undefined ? null : { line, html }; paint() },
      lineEl: (i) => $$(".ed-ln", linesEl)[i],
      vim(on) { s.vim = on; s.cmd = null; s.message = ""; mode(on ? "normal" : "standard"); if (!on) area.readOnly = false; paint() },
    }
    area.value = code
    area.setSelectionRange(at, at)
    paint()
    return api
  }

  // --- Navigation between screens, on the browser's View Transitions ----------------------------------
  let running = null
  const change = async (kind, update) => {
    running?.skipTransition()
    if (!document.startViewTransition || calm()) {
      update()
      if (calm()) $("[data-view]:not([hidden])")?.animate([{ opacity: 0 }, { opacity: 1 }], 120)
      return
    }
    root.dataset.nav = kind
    const vt = document.startViewTransition(update)
    running = vt
    vt.ready.catch(() => {})
    try { await vt.finished } catch {}
    if (running === vt) { delete root.dataset.nav; running = null }
  }

  /** Runs the checks: compile, then one result after another. A new call or an edit stops the old one. */
  let turn = 0
  const stop = () => { turn += 1 }
  const check = async (code, { compiling, each, done, broken, gap = 110, build = 320 }) => {
    const mine = (turn += 1)
    const live = () => mine === turn
    compiling?.()
    await sleep(build)
    if (!live()) return
    const report = grade(code)
    if (report.compile) return broken(report.compile)
    for (const [i, r] of report.results.entries()) {
      await each(i, r, live)
      if (!live()) return
      await sleep(gap)
      if (!live()) return
    }
    await sleep(130)
    if (live()) done(report)
  }

  /** A draggable, keyboard-operable divider. Writes one custom property; double click puts it back. */
  const split = (bar, { box, name, axis = "x", from = "start", min, max, base }) => {
    const size = () => (axis === "x" ? box.clientWidth : box.clientHeight)
    let value = null
    const set = (px) => {
      value = Math.max(min(size()), Math.min(max(size()), px))
      box.style.setProperty(name, `${Math.round(value)}px`)
      bar.setAttribute("aria-valuenow", Math.round((value / size()) * 100))
    }
    const now = () => value ?? base()
    bar.addEventListener("pointerdown", (e) => {
      e.preventDefault()
      bar.setPointerCapture(e.pointerId)
      box.classList.add("is-sizing")
      const start = axis === "x" ? e.clientX : e.clientY
      const was = now()
      const move = (m) => set(was + ((axis === "x" ? m.clientX : m.clientY) - start) * (from === "start" ? 1 : -1))
      const up = () => { box.classList.remove("is-sizing"); bar.removeEventListener("pointermove", move) }
      bar.addEventListener("pointermove", move)
      bar.addEventListener("pointerup", up, { once: true })
      bar.addEventListener("pointercancel", up, { once: true })
    })
    bar.addEventListener("keydown", (e) => {
      const way = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
      if (!way) return
      e.preventDefault()
      set(now() + way * 24 * (from === "start" ? 1 : -1))
    })
    bar.addEventListener("dblclick", () => { value = null; box.style.removeProperty(name) })
    return { set, reset: () => { value = null; box.style.removeProperty(name) } }
  }
  const divider = (cls, axis, label) => `<div class="split ${cls}" role="separator" tabindex="0" aria-orientation="${axis === "x" ? "vertical" : "horizontal"}" aria-label="${label}" aria-valuenow="40"></div>`

  /** Points at the part of the code a sentence is about: up to two boxes that glide to their place. */
  const lens = (list, host) => {
    const body = $(".ed-body", host)
    const boxes = [0, 1].map(() => { const b = document.createElement("span"); b.className = "lens"; body.append(b); return b })
    const place = (what) => {
      const parts = what.includes("{ }") ? ["{", "}"] : [what]
      const area = $("textarea", host)
      const code = area.value
      const spots = parts.map((p) => (p === "}" ? code.lastIndexOf(p) : code.indexOf(p)))
      boxes.forEach((b, i) => {
        const at = spots[i] ?? spots[0]
        if (at === undefined || at < 0) return b.classList.remove("is-on")
        const before = code.slice(0, at).split("\n")
        b.style.setProperty("--l", before.length - 1)
        b.style.setProperty("--c", before.at(-1).length)
        b.style.setProperty("--w", (parts[i] ?? parts[0]).replace(/\p{Extended_Pictographic}/gu, "..").length)
        b.classList.add("is-on")
      })
    }
    const off = () => { for (const b of boxes) b.classList.remove("is-on"); for (const li of $$("[data-find]", list)) li.classList.remove("is-lit") }
    const on = (e) => { const li = e.target.closest("[data-find]"); if (!li) return; off(); li.classList.add("is-lit"); place(li.dataset.find) }
    list.addEventListener("pointerover", on)
    list.addEventListener("focusin", on)
    list.addEventListener("pointerleave", off)
    list.addEventListener("focusout", off)
    return { place, off }
  }

  return { attemptAt, hello, helloSteps, facts, more, printed, credits, split, divider, lens, modules, lessons, totalSteps, steps, objectives, brief, note, hints, checks, attempt, solution, quiz, vimKeys, $, $$, root, calm, sleep, esc, anim, vars, hl, block, grade, makeEditor, change, check, stop }
})()
