const D = (() => {
  const { $, $$, anim } = U
  const spring = "linear(0,.009,.035 2.1%,.141,.281 6.7%,.723 12.9%,.938 16.7%,1.017,1.077,1.121,1.149 24.3%,1.159,1.163,1.161,1.154 29.9%,1.129 32.8%,1.051 39.6%,1.017 43.1%,.991,.977 51%,.974 53.8%,.975 57.1%,.997 69.8%,1.003 76.9%,1.004 83.8%,1)"
  const top = (step, lesson = "Arithmetic, inference and Fibonacci") => `<header class="top"><button class="home" data-go="home" aria-label="umilka, home">${U.logo()}</button>${step ? `<div class="crumb"><span class="sep"></span><button class="c-course" data-go="course">Rust fundamentals</button><span class="sep"></span><b>${lesson}</b></div>` : ""}<span class="grow"></span>${step ? `<span class="count">Step ${step} of 6</span>` : ""}${U.searchBtn()}${U.profile()}</header>`
  // A spine: a finished step on the left, a coming one on the right. dip makes the pile taper.
  const spine = (list, i, now, { all = false, set = "s" } = {}) => {
    const s = list[i - 1]
    const next = i > now
    const done = all || !next
    const act = set === "h" ? (i === 1 ? `data-go="explainer"` : `data-act="other2"`) : i >= 5 ? `data-go="${i === 5 ? "exercise" : "quiz"}"` : `data-act="other"`
    return `<button class="spine${set === "s" ? ` v-${i}` : ""}${next ? " is-next" : ""}${done ? " is-done" : ""}" ${act} data-tip="${s.title}|${s.kind}" data-tip-side="${next ? "left" : "right"}" data-v="d:${Math.abs(now - i)};dip:${Math.abs(now - i) * 9 + 5}px" aria-label="Step ${i}, ${s.title}${done ? ", done" : ""}">${done ? U.icon("check") : ""}<span>${s.title}</span></button>`
  }
  const check = (title, i) => `<li class="chk" data-i="${i}"><span class="sock"><span class="peg"></span></span><span>${title}</span><div class="why"><div></div></div></li>`
  const tray = (id) => `${U.divider("split-out", "y", "Resize the output")}<div class="tray" id="${id}"><div class="tray-hd"><div role="tablist" class="seg" aria-label="Output"><span class="thumb"></span><button role="tab" data-act="tab" data-tab="out" aria-selected="true">Output</button><button role="tab" data-act="tab" data-tab="err" aria-selected="false" tabindex="-1">Compiler</button></div><span class="grow"></span><span class="lamp quiet"></span></div><div class="tray-in"></div></div>`
  const quietOut = `<p class="empty">Nothing printed yet. Run shows what <code>main</code> prints. <kbd>Ctrl ↵</kbd></p>`

  const home = () => `${top()}<main class="home-v">
    <section class="now">
      <div class="hello"><p class="quiet">Still on your desk</p><h1 data-sk>Fibonacci</h1><p class="lead" data-sk>Two sheets left in <b>Arithmetic, inference and Fibonacci</b>. The base case is written. The recursive one is not right yet.</p><button class="btn btn-main btn-big" data-go="exercise">Continue ${U.icon("right")}</button></div>
      <button class="pile" data-go="exercise" aria-label="Continue with Fibonacci">
        ${[4, 3, 2, 1].map((k) => `<span class="leaf v-${5 - k}" data-v="k:${k}"></span>`).join("")}<span class="leaf is-next v-6"></span>
        <span class="face v-5"><span class="hd"><span>Fibonacci</span><span class="count">Step 5 of 6</span></span><span class="code" data-sk>${U.block(U.attempt)}</span></span>
      </button>
      <aside class="after"><h2>After this</h2><ol>
        <li><button data-go="quiz"><b>When does fib panic?</b><span>Quiz, 3 questions, ends the lesson</span></button></li>
        ${U.lessons.slice(3, 7).map((l) => `<li><button data-act="lesson"><b>${l.title}</b><span>Lesson ${l.n}, ${l.minutes} minutes</span></button></li>`).join("")}</ol></aside>
    </section>
    <section class="shelf"><div class="shelf-hd"><h2>Rust fundamentals</h2><span class="quiet"><span class="js-done">15</span> of ${U.totalSteps} steps</span><button class="ghost" data-go="course">All 45 lessons ${U.icon("right")}</button></div>
      <div class="piles">${U.modules.map((m) => { const done = m.lessons.filter((l) => l.n < 3).length; return `<button class="mod" data-go="course"><span class="slabs" data-sk>${m.lessons.map((l) => `<span class="slab${l.n < 3 ? " is-done" : l.n === 3 ? " is-now" : ""}"${l.n === 3 ? ` data-v="p:.67"` : ""} data-tip="${l.n}. ${l.title}"></span>`).join("")}</span><b>${m.title}</b><span>${done ? `${done} of ${m.lessons.length} lessons` : `${m.lessons.length} lessons`}</span></button>` }).join("")}</div>
    </section></main>`

  const card = (l) => {
    const is = l.n < 3 ? "done" : "todo"
    if (l.n === 3) return `<li data-is="todo"><button class="card is-now" data-go="exercise"><span class="no">3</span><span>${l.title}</span><span class="min">${l.minutes} min</span><span class="more"><span class="pegs">${U.steps.map((s, i) => `<i class="${i < 4 ? "is-done" : ""}" data-tip="${s.title}"></i>`).join("")}</span><span class="btn btn-main">Continue</span></span></button></li>`
    return `<li data-is="${is}"><button class="card is-${is}" ${l.n === 2 ? `data-go="explainer"` : `data-act="lesson"`} data-sk><span class="no">${l.n}</span><span>${l.title}</span><span class="min">${l.n < 3 ? U.icon("check") : `${l.minutes} min`}</span></button></li>`
  }
  const course = () => `${top()}<main class="course"><header class="c-side"><h1>Rust fundamentals</h1><p class="c-lead">Learn Rust from the ground up. Every example runs in your browser, and almost every step asks you to write or fix code.</p><div class="gauge"><p><b class="js-done">15</b><span>of ${U.totalSteps} steps</span></p><div class="meter" role="img" aria-label="6 percent done">${U.modules.map((m) => `<i data-v="g:${m.lessons.reduce((a, l) => a + l.steps.length, 0)};p:${m.n === 1 ? 15 / 33 : 0}"></i>`).join("")}</div></div><button class="btn btn-main btn-big" data-go="exercise">Continue with Fibonacci ${U.icon("right")}</button><div class="seg filter" role="radiogroup" aria-label="Which lessons"><span class="thumb"></span><button role="radio" aria-checked="true" data-act="filter" data-f="all">All 45</button><button role="radio" aria-checked="false" data-act="filter" data-f="todo">To do 43</button><button role="radio" aria-checked="false" data-act="filter" data-f="done">Done 2</button></div></header>
    <div class="mods">${U.modules.map((m) => `<section><div class="m-hd"><h2>${m.title}</h2><span>${m.n === 1 ? "2 of 6" : m.lessons.length}</span></div><ol>${m.lessons.map(card).join("")}</ol></section>`).join("")}</div>
    <p class="credit">An independent adaptation of Comprehensive Rust by Google LLC and the Comprehensive Rust contributors. Not affiliated with or endorsed by Google. Text CC BY 4.0, code Apache 2.0.</p></main>`

  const phoneTabs = `<div role="tablist" class="seg pane-tabs" aria-label="Parts of the exercise"><span class="thumb"></span><button role="tab" aria-selected="true" data-act="pane" data-pane="task">Task</button><button role="tab" aria-selected="false" data-act="pane" data-pane="code">Code</button><button role="tab" aria-selected="false" data-act="pane" data-pane="checks">Checks<i class="js-badge"></i></button></div>`
  const exercise = () => `${top(5)}<main class="table" id="desk5"><div class="stack">${[1, 2, 3, 4].map((i) => spine(U.steps, i, 5)).join("")}<section class="sheet v-5"><div class="ex" data-pane="task">${phoneTabs}
      <div class="side"><div class="words"><h1 data-sk>Fibonacci</h1><div class="txt" data-sk>${U.brief}</div><p class="note" data-sk>${U.note}</p>
        <div class="hints">${U.hints.map((h, i) => `<div class="hint" data-n="${i + 1}" aria-hidden="true"><div><p>${h}</p></div></div>`).join("")}<div class="hint-row"><button class="ghost js-hint" data-act="hint">${U.icon("bulb")}<span>Hint 1 of 2</span></button><button class="ghost" data-act="solution">${U.icon("eye")}Solution</button></div></div></div>
        <div class="checks"><h2>Checks<span class="js-tally"></span></h2><ol>${U.checks.map(check).join("")}</ol></div></div>
      ${U.divider("split-side", "x", "Resize the instructions")}
      <div class="bench"><div class="bench-in"><div class="file"><span class="mono">main.rs</span><span class="quiet saved" data-tip="Your code is saved as you type">Saved</span></div>
        <div id="ed" data-sk></div><div class="vimline"><div><b class="js-mode"></b><span class="js-vmsg grow"></span><span class="js-pos"></span></div></div>
        ${tray("tray")}</div>
        <div class="acts"><span class="msg" role="status"></span><button class="btn js-run" data-act="run">Run <kbd>Ctrl ↵</kbd></button><button class="btn btn-main js-check" data-act="check"><span class="roll">Check <kbd>Ctrl ⇧ ↵</kbd></span></button></div></div>
    </div></section>${spine(U.steps, 6, 5)}</div>${U.credits(3)}</main>`

  const token = (t) => `<code class="tok">${U.hl(t)}</code>`
  const more = () => `<aside class="xp-more"><h2>More to explore</h2><div data-sk>${U.more}</div><h2>In this lesson</h2><ol class="xp-steps">${U.helloSteps.map((s, i) => `<li><button ${i ? `data-act="other2"` : `aria-current="step"`}><span class="sock"><span class="peg">${U.icon("check")}</span></span><span>${s.title}</span><span class="quiet">${s.kind}</span></button></li>`).join("")}</ol></aside>`
  const explainer = () => `${top(1, "Types and values")}<main class="table" id="desk1"><div class="stack"><section class="sheet"><div class="xp">
      <div class="xp-left"><article class="words xp-text"><h1 data-sk>Hello, World</h1><p class="xp-lead" data-sk>Let us jump into the simplest possible Rust program, a classic Hello World program.</p><h2>What you see</h2><ul class="facts">${U.facts.map(([f, t]) => `<li><button data-find='${f}' data-sk>${token(f)}<span>${t}</span></button></li>`).join("")}</ul></article>${more()}</div>
      <div class="bench"><div class="bench-in"><div class="file"><span class="mono">main.rs</span><span class="quiet">Change it, it is yours</span></div><div id="ed0" data-sk></div>${tray("tray0")}</div>
        <div class="acts"><span class="msg"></span><button class="btn js-run0" data-act="run0">Run <kbd>Ctrl ↵</kbd></button><button class="btn btn-main" data-act="other2">Next: Print two lines ${U.icon("right")}</button></div></div>
    </div></section>${[2, 3, 4, 5, 6].map((i) => spine(U.helloSteps, i, 1, { all: true, set: "h" })).join("")}</div>${U.credits(2)}</main>`

  const quiz = () => `${top(6)}<main class="table" id="desk6"><div class="stack">${[1, 2, 3, 4, 5].map((i) => spine(U.steps, i, 6)).join("")}<section class="sheet v-6"><div class="qz" id="qz"></div></section></div>${U.credits(3)}</main>`

  let editor, hello, busy = false, picked = -1, graded = null
  const rows = () => $$("#desk5 .chk")
  const setMain = (el, html, act) => {
    if (el.dataset.act === act && el.dataset.html === html) return
    el.dataset.act = act
    el.dataset.html = html
    const old = $(".roll", el)
    old.innerHTML = html
    anim(old, [{ transform: "translateY(22px)", opacity: 0 }, { transform: "none", opacity: 1 }], 200)
  }
  const tidy = () => {
    for (const r of rows()) { delete r.dataset.is; r.classList.remove("is-open") }
    $("#desk5").classList.remove("is-clear")
    $("#desk5 .is-next").classList.remove("is-ready")
    $(".js-tally").textContent = ""
    const msg = $("#desk5 .msg")
    msg.textContent = ""
    msg.classList.remove("is-pass")
    const btn = $(".js-check")
    btn.classList.remove("is-down", "is-busy")
    setMain(btn, "Check <kbd>Ctrl ⇧ ↵</kbd>", "check")
    badge("")
  }
  const badge = (text, bad) => { const b = $(".js-badge"); b.textContent = text; b.classList.toggle("is-bad", Boolean(bad)) }
  /** The tray under the editor: which tab, how the run ended, and what it says. */
  const output = (kind, text, box = $("#tray")) => {
    const err = kind === "error"
    box.dataset.kind = kind
    U.pick($(".seg", box), $(`[data-tab=${err ? "err" : "out"}]`, box))
    $(".lamp", box).textContent = { busy: "Compiling", ok: "Finished", panic: "Panicked", error: "Does not compile", none: "" }[kind]
    $(".tray-in", box).innerHTML = kind === "busy" ? `<span class="shuttle"></span>` : kind === "none" ? quietOut : `<pre>${text}</pre>`
    if (kind === "ok" || kind === "panic" || err) anim($(".tray-in pre", box), [{ transform: "translateY(8px)", opacity: 0 }, { transform: "none", opacity: 1 }], 180)
    box.out = { kind, text }
  }
  const compiler = (message, line, code) => `<b class="t-bad">error</b>: ${U.esc(message)}\n  <span class="t-c">--&gt; main.rs:${line + (code === "hello" ? 1 : 21)}</span>`

  const drawQuiz = (way) => {
    const q = U.quiz[U.state.q]
    picked = -1
    graded = null
    const box = $("#qz")
    box.innerHTML = `<div class="qz-ask"><h1>When does fib panic?<span class="pips">${U.quiz.map((_, i) => `<i class="${i < U.state.q ? "is-done" : i === U.state.q ? "is-now" : ""}"></i>`).join("")}</span></h1><p class="ask" id="ask">${q.prompt}</p>${q.code ? `${q.label ? `<p class="quiet code-lab">${q.label}</p>` : ""}<pre class="code">${U.block(q.code)}</pre>` : ""}</div>
      <div class="qz-pick"><div class="opts" data-n="${q.options.length}" role="radiogroup" aria-labelledby="ask">${q.options.map((o, i) => `<button class="opt" role="radio" aria-checked="false" data-act="pick" data-i="${i}"><span class="row"><span class="key">${"abcd"[i]}</span><span>${o}</span></span><span class="say"><span><p></p></span></span></button>`).join("")}</div><div class="acts"><span class="msg"></span><button class="btn btn-main js-q" data-act="answer" disabled><span class="roll">Check</span></button></div></div>`
    for (const s of $$(".say>span", box)) { const d = document.createElement("div"); d.append(...s.childNodes); s.replaceWith(d) }
    if (way) [...box.children].forEach((el, i) => anim(el, [{ transform: "translateX(46px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, delay: i * 40 }))
  }

  const finish = () => {
    U.state.finished = true
    count()
    const el = document.createElement("div")
    el.id = "fin"
    el.innerHTML = `<div class="deck">${[0, 1, 2, 3, 4].map(() => "<div></div>").join("")}<div>${U.mark()}</div></div><div><h1 tabindex="-1">Lesson 3 is on the pile</h1><ul>${U.objectives.map((o) => `<li><span class="peg">${U.icon("check")}</span><span>${o}</span></li>`).join("")}</ul><div class="go"><button class="btn btn-main btn-big" data-act="leave">Next: Blocks, if and match</button><span class="quiet">22 minutes</span></div></div>`
    document.body.append(el)
    $("h1", el).focus({ preventScroll: true })
    U.say("Lesson 3 finished")
    anim(el, [{ opacity: 0 }, { opacity: 1 }], 140)
    // Six sheets come in from both sides, square up, and land once as one block.
    const sheets = $$(".deck>div", el)
    sheets.forEach((s, i) => {
      const side = i % 2 ? 1 : -1
      s.style.transform = `translate(${(5 - i) * -5}px,${(5 - i) * 5}px)`
      anim(s, [{ transform: `translate(${side * (420 - i * 30)}px,${40 - i * 14}px) rotate(${side * 15}deg)`, opacity: 0 }, { transform: `translate(${side * 8}px,-14px) rotate(${side * 2.4}deg)`, opacity: 1, offset: 0.72 }, { transform: s.style.transform, opacity: 1 }], { duration: 400, delay: i * 45 })
    })
    anim($(".deck", el), [{ transform: "none" }, { transform: "translateY(-16px)", offset: 0.35, easing: "cubic-bezier(.6,0,.9,.4)" }, { transform: "translateY(5px) scale(1.012,.985)", offset: 0.68 }, { transform: "none" }], { duration: 330, delay: 610 })
    anim($(".l-run", el), [{ transform: "translateX(0)" }, { transform: "translateX(-2.4px)", offset: 0.3, easing: "cubic-bezier(.3,0,.2,1)" }, { transform: "translateX(1.4px)", offset: 0.62 }, { transform: "translateX(-.25px)", offset: 0.82 }, { transform: "none" }], { duration: 560, delay: 800 })
    anim($("h1", el), [{ transform: "translateY(18px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, delay: 120 })
    $$("li", el).forEach((li, i) => { anim(li, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 220, delay: 240 + i * 50 }); anim($(".peg", li), [{ transform: "translateY(-14px) scale(1.5)" }, { transform: "none" }], { duration: 420, delay: 300 + i * 50, easing: spring }) })
    anim($(".go", el), [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 420 })
  }
  let shown = 0
  const count = () => { const n = U.done(); for (const el of $$(".js-done")) U.count(el, n, shown); shown = n }

  const api = {
    get editor() { return editor },
    mount() {
      $("#app").innerHTML = `<div data-view="home">${home()}</div><div data-view="course">${course()}</div><div data-view="explainer">${explainer()}</div><div data-view="exercise">${exercise()}</div><div data-view="quiz">${quiz()}</div>${U.dialogs()}`
      editor = U.makeEditor($("#ed"), {
        onMode: (s) => {
          $(".js-mode").textContent = s.mode === "command" ? `:${s.cmd}` : `-- ${s.mode.toUpperCase()} --`
          $(".js-vmsg").textContent = s.message || s.pending
          $(".js-pos").textContent = `${s.line},${s.col}`
        },
        onEdit: () => api.edited(),
        at: U.attemptAt,
      })
      hello = U.makeEditor($("#ed0"), { code: U.hello, first: 1, fold: false, at: 26, onEdit: () => output("none", "", $("#tray0")) })
      U.lens($(".facts"), $("#ed0"))
      output("none", "")
      output("ok", "Hello 🌍!", $("#tray0"))
      for (const [q, w] of [["#desk5 .ex", 1]]) {
        const box = $(q)
        U.split($(".split-side"), { box, name: "--w1", min: () => 280, max: (n) => n * 0.55, base: () => $(".split-side").getBoundingClientRect().left - box.getBoundingClientRect().left })
      }
      for (const id of ["#tray", "#tray0"]) {
        const tr = $(id), box = tr.parentElement
        U.split($(".split-out", box), { box, axis: "y", from: "end", name: "--h-out", min: () => 52, max: (n) => n * 0.6, base: () => tr.offsetHeight })
      }
      drawQuiz()
    },
    edited() { U.stop(); busy = false; if ($(".js-check").dataset.act === "next" || rows().some((r) => r.dataset.is) || $(".is-busy")) tidy() },
    vimmed(on) { $(".vimline").classList.toggle("is-off", !on) },
    canGoOn: () => $(".js-check").dataset.act === "next",
    enter(view, move) {
      count()
      if (move === "load" || (view === "home" && move === "back")) {
        if (view === "home") {
          $$(".piles .mod").forEach((m, i) => $$(".slab", m).forEach((s, k) => anim(s, [{ transform: "translateY(-26px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 240, delay: 60 + i * 22 + k * 24 })))
        }
      }
      requestAnimationFrame(() => { for (const seg of $$(".seg")) { const on = $("[aria-selected=true],[aria-checked=true]", seg); if (on?.offsetWidth) U.pick(seg, on) } })
      if (view === "course") $$(".meter i").forEach((m, i) => anim(m, [{ transform: "scaleX(0)" }, { transform: "none" }], { duration: 300, delay: 60 + i * 30 }))
      if (view === "explainer") $$(".facts li").forEach((li, i) => anim(li, [{ transform: "translateY(12px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, delay: 80 + i * 28 }))
      if (view === "course") $$(".mods section").forEach((s, i) => $$("li", s).forEach((li, k) => anim(li, [{ transform: `translateY(${-18 - k * 10}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, delay: i * 24 + k * 14 })))
      if (view === "exercise") setTimeout(() => innerWidth > 820 && editor.area.focus({ preventScroll: true }), 30)
      if (view === "quiz") { if (graded === null) drawQuiz() }
    },
    hint(n) {
      const h = $(`.hint[data-n="${n}"]`)
      h.setAttribute("aria-hidden", "false")
      const b = $(".js-hint")
      if (n >= 2) b.hidden = true
      else $("span", b).textContent = "Hint 2 of 2"
      setTimeout(() => h.scrollIntoView({ block: "nearest", behavior: U.calm() ? "auto" : "smooth" }), 230)
    },
    async run() {
      U.stop()
      if (U.state.view === "explainer") return api.acts.run0()
      const b = $(".js-run")
      b.classList.add("is-down")
      output("busy")
      await U.sleep(340)
      b.classList.remove("is-down")
      const r = U.grade(editor.code)
      if (r.compile) return api.broken(r.compile)
      output(r.panicked ? "panic" : "ok", U.esc(r.printed))
      U.say(r.printed)
    },
    broken(c) { tidy(); output("error", compiler(c.message, c.line)); editor.diag(c.line, `<b>${U.esc(c.message)}</b>`); $("#desk5 .msg").textContent = "The compiler stopped before the checks." },
    async check() {
      const btn = $(".js-check")
      tidy()
      editor.diag()
      api.acts.pane($("[data-pane=checks][role=tab]"))
      await U.check(editor.code, {
        gap: 60,
        compiling: () => { btn.classList.add("is-down", "is-busy"); output("busy") },
        each: async (i, r, live) => {
          const row = rows()[i]
          row.dataset.is = "turn"
          await U.sleep(70)
          if (!live()) return
          row.dataset.is = r.ok ? "pass" : "fail"
          const peg = $(".peg", row)
          peg.innerHTML = U.icon(r.ok ? "check" : "cross")
          if (r.ok) anim(peg, [{ transform: "translateY(-20px) scale(1.5)", opacity: 0 }, { transform: "translateY(-3px) scale(1.15)", opacity: 1, offset: 0.35 }, { transform: "none", opacity: 1 }], { duration: 380, easing: spring })
          // It does not fit: it drops, knocks on the rim and comes to rest beside the socket.
          else anim(peg, [{ transform: "translate(-3px,-18px) rotate(-14deg)", opacity: 0 }, { transform: "translate(-3px,3px) rotate(-14deg)", opacity: 1, offset: 0.38, easing: "ease-out" }, { transform: "translate(2px,-5px) rotate(6deg)", offset: 0.68, easing: "ease-in" }, { transform: "none" }], { duration: 300, easing: "ease-in" })
        },
        broken: (c) => api.broken(c),
        done: (report) => {
          btn.classList.remove("is-down", "is-busy")
          const all = report.passed === 4
          output(report.panicked ? "panic" : "ok", U.esc(report.printed))
          badge(all ? "4" : `${report.passed}`, !all)
          $(".js-tally").textContent = `${report.passed} of 4`
          const msg = $("#desk5 .msg")
          if (all) {
            U.state.solved = true
            count()
            msg.textContent = "All checks passed. Well done."
            msg.classList.add("is-pass")
            $("#desk5").classList.add("is-clear")
            $("#desk5 .is-next").classList.add("is-ready")
            setMain(btn, `Next step <kbd>Ctrl ⇧ ↵</kbd>`, "next")
            U.say("All checks passed")
            return
          }
          msg.textContent = report.passed ? `${report.passed} in place. Start with the first that did not fit.` : "Not yet. Start with the first one."
          const r = report.results[report.first]
          const row = rows()[report.first]
          if (!r.hidden) { $(".why>div", row).innerHTML = `<dl class="pair"><dt>Expected</dt><dd>${U.esc(r.expected)}</dd><dt>Your code gave</dt><dd class="got">${U.esc(r.got)}</dd></dl>`; row.classList.add("is-open") }
          const small = report.results[2].ok ? r : report.results[2]
          if (small.label) editor.diag(report.line, `<b>${small.label}</b> should be <b>${small.expected}</b>, this gives <b>${U.esc(small.got)}</b>`)
          U.say(`${report.passed} of 4 checks passed`)
        },
      })
    },
    next() { U.go("quiz", "step") },
    reset() { editor.set(U.attempt, U.attempt.indexOf("+ n\n") + 2); tidy(); output("none", ""); $("#desk5 .ex").style.removeProperty("--w1"); for (const h of $$(".hint")) h.setAttribute("aria-hidden", "true"); $(".js-hint").hidden = false; $(".js-hint span").textContent = "Hint 1 of 2"; $("#fin")?.remove(); drawQuiz() },
    acts: {
      other2: () => U.toast("Only step 1 of this lesson is built in this prototype."),
      async run0() {
        const b = $(".js-run0"), box = $("#tray0")
        b.classList.add("is-down")
        output("busy", "", box)
        await U.sleep(320)
        b.classList.remove("is-down")
        const r = U.printed(hello.code)
        if (r.error) { hello.diag(r.line, `<b>${U.esc(r.error)}</b>`); output("error", compiler(r.error, r.line, "hello"), box) } else { hello.diag(); output("ok", U.esc(r.text), box) }
      },
      tab(el) {
        const box = el.closest(".tray")
        U.pick(el.parentElement, el)
        const { kind, text } = box.out
        const want = el.dataset.tab === "err"
        $(".tray-in", box).innerHTML = want ? (kind === "error" ? `<pre>${text}</pre>` : `<p class="empty">The compiler has nothing to say.</p>`) : kind === "none" || kind === "error" ? quietOut : `<pre>${text}</pre>`
      },
      pane(el) { $("#desk5 .ex").dataset.pane = el.dataset.pane; U.pick(el.parentElement, el); if (el.dataset.pane === "code") editor.paint() },
      filter(el) {
        U.pick(el.parentElement, el)
        const f = el.dataset.f
        for (const li of $$(".mods li")) { const hide = f !== "all" && li.dataset.is !== f; if (li.hidden && !hide) anim(li, [{ transform: "translateY(-14px)", opacity: 0 }, { transform: "none", opacity: 1 }], 220); li.hidden = hide }
        for (const m of $$(".mods section")) m.classList.toggle("is-empty", !$("li:not([hidden])", m))
      },
      pick(el) {
        if (graded === true) return
        graded = null
        picked = +el.dataset.i
        for (const o of $$(".opt")) { o.setAttribute("aria-checked", o === el); o.classList.remove("is-wrong", "is-open") }
        $(".js-q").disabled = false; setMain($(".js-q"), "Check", "answer")
      },
      answer() {
        if (picked < 0) return U.toast("Pick an answer first.")
        const q = U.quiz[U.state.q]
        const el = $$(".opt")[picked]
        const right = picked === q.answer
        graded = right
        $("p", el).innerHTML = right ? q.explanation : q.feedback[picked]
        el.classList.add("is-open", right ? "is-right" : "is-wrong")
        if (right) {
          anim(el, [{ transform: "scale(1)" }, { transform: "scale(.985)", offset: 0.3 }, { transform: "none" }], { duration: 260 })
          setMain($(".js-q"), U.state.q < 2 ? `Next question ${U.icon("right")}` : `Finish the lesson ${U.icon("right")}`, "onward")
        } else anim(el, [{ transform: "none" }, { transform: "translateX(16px) rotate(.8deg)", offset: 0.35 }, { transform: "translateX(-3px)", offset: 0.75 }, { transform: "none" }], { duration: 300, easing: "ease-out" })
        U.say(right ? "Right" : "Not quite")
      },
      onward() { if (U.state.q < 2) { U.state.q += 1; drawQuiz(true) } else finish() },
      leave() { $("#fin").remove(); U.go("course") },
    },
  }
  return api
})()
U.boot(D)
