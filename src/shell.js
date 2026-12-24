// The prototype's own bar, routing, theme and motion switches. Not part of any design.
U.boot = (d) => {
  const { $, $$, root } = U
  const query = new URLSearchParams(location.hash.split("?")[1] ?? "")
  const views = ["home", "course", "explainer", "exercise", "quiz"]
  const state = (U.state = { view: "home", solved: query.has("solved"), finished: false, hint: 0, q: +(query.get("q") ?? 1) - 1, vim: true })
  U.done = () => 15 + (state.solved ? 1 : 0) + (state.finished ? 1 : 0)

  root.toggleAttribute("data-bare", query.has("bare"))
  const media = matchMedia("(prefers-reduced-motion: reduce)")
  const setCalm = (on) => { root.toggleAttribute("data-calm", on); $("#p-calm")?.setAttribute("aria-pressed", on) }
  const theme = () => root.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  const paintTheme = (t) => { root.dataset.theme = t; $("#p-theme").textContent = t === "dark" ? "Light" : "Dark"; for (const b of $$(".me-themes button")) b.setAttribute("aria-checked", b.dataset.act === t); d.themed?.(t) }
  U.theme = theme

  $("#proto").innerHTML = `<nav aria-label="Prototype">${views.map((v) => `<button data-go="${v}">${v[0].toUpperCase()}${v.slice(1)}</button>`).join("")}</nav><span class="gap"></span><button id="p-fix" title="Types the missing call for you">Type the fix</button><button id="p-vim" aria-pressed="true">Vim</button><button id="p-theme">Dark</button><button id="p-calm" aria-pressed="false" title="Preview reduced motion">Calm</button><button id="p-load" title="Shows this screen while it loads">Loading</button><button id="p-reset">Reset</button>`

  U.go = (view, kind) => {
    if (!views.includes(view)) view = "home"
    const from = views.indexOf(state.view)
    const move = kind ?? (view === state.view ? "same" : views.indexOf(view) > from ? "forward" : "back")
    U.stop()
    return U.change(move, () => {
      state.view = view
      root.dataset.view = view
      for (const el of $$("[data-view]:not(html)")) el.hidden = el.dataset.view !== view
      for (const b of $$("#proto [data-go]")) b.setAttribute("aria-current", b.dataset.go === view)
      window.scrollTo(0, 0)
      history.replaceState(null, "", `#${view}${query.size ? `?${query}` : ""}`)
      d.enter?.(view, move)
    })
  }
  U.setTheme = (t = theme() === "dark" ? "light" : "dark") => U.change("theme", () => paintTheme(t))
  U.toast = (message, action) => {
    const t = $("#toast")
    t.innerHTML = `<span>${message}</span>${action ? `<button data-act="${action[1]}">${action[0]}</button>` : ""}`
    t.classList.remove("is-on")
    void t.offsetWidth
    t.classList.add("is-on")
    clearTimeout(U.toast.t)
    U.toast.t = setTimeout(() => t.classList.remove("is-on"), action ? 6000 : 2400)
  }
  U.say = (message) => { $("#live").textContent = message }

  /** Replays the loading state of the current screen, then lets the content arrive. */
  const load = async () => {
    root.setAttribute("data-loading", "")
    await U.sleep(1400)
    root.removeAttribute("data-loading")
    d.enter?.(state.view, "load")
  }

  // --- Command palette: every lesson, step and action -------------------------------------------------
  const entries = [
    { group: "Go to", name: "Continue: Fibonacci", go: "exercise" },
    { group: "Go to", name: "Home", go: "home" },
    { group: "Go to", name: "Rust fundamentals", go: "course" },
    { group: "Do", name: "Run", key: "Ctrl ↵", run: "run", in: "exercise" },
    { group: "Do", name: "Check", key: "Ctrl ⇧ ↵", run: "check", in: "exercise" },
    { group: "Do", name: "Show a hint", run: "hint", in: "exercise" },
    { group: "Do", name: "Turn Vim mode on or off", run: "vim" },
    { group: "Do", name: "Switch between light and dark", run: "theme" },
    { group: "Do", name: "Settings", run: "settings" },
    ...U.steps.map((s, i) => ({ group: "Steps in this lesson", no: i + 1, name: s.title, note: s.kind, ...(i === 4 ? { go: "exercise" } : i === 5 ? { go: "quiz" } : { run: "other" }) })),
    ...U.lessons.map((l) => ({ group: "Lessons", no: l.n, name: l.title, note: U.modules[l.m].title, ...(l.n === 2 ? { go: "explainer" } : l.n === 3 ? { go: "exercise" } : { run: "lesson" }) })),
  ]
  const match = (name, q) => {
    const low = name.toLowerCase()
    const at = low.indexOf(q)
    if (at >= 0) return { score: at === 0 ? 0 : low[at - 1] === " " ? 1 : 2, marks: [...q].map((_, i) => at + i) }
    const marks = []
    let from = 0
    for (const c of q) { const i = low.indexOf(c, from); if (i < 0) return null; marks.push(i); from = i + 1 }
    return marks.at(-1) - marks[0] > q.length * 3 ? null : { score: 3 + marks.at(-1) - marks[0], marks }
  }
  const palette = {
    active: 0,
    open() { menu(null); const box = $("#palette"); if (box.open) return; $("input", box).value = ""; this.draw(); box.showModal(); $("input", box).focus(); this.move(0, true) },
    draw() {
      const box = $("#palette")
      const q = $("input", box).value.trim().toLowerCase()
      let found = entries.filter((e) => !e.in || e.in === state.view).map((e) => ({ e, m: match(e.name, q) })).filter((x) => x.m)
      if (q) found = found.sort((a, b) => a.m.score - b.m.score).slice(0, 30)
      this.found = found
      let group = null
      $(".pal-list", box).innerHTML = found.length ? `<span class="pal-hl"></span>${found.map(({ e, m }, i) => {
        const head = !q && e.group !== group ? `<p class="pal-g">${(group = e.group)}</p>` : ""
        const name = q ? [...e.name].map((c, k) => (m.marks.includes(k) ? `<mark>${U.esc(c)}</mark>` : U.esc(c))).join("") : U.esc(e.name)
        return `${head}<button class="pal-i" role="option" id="pal-${i}" data-n="${i}" tabindex="-1"><span class="pal-no">${e.no ?? ""}</span><span class="pal-n">${name}</span><span class="pal-note">${e.key ? `<kbd>${U.keys(e.key)}</kbd>` : q && !e.note ? e.group : (e.note ?? "")}</span></button>`
      }).join("")}` : `<div class="pal-none"><b>Nothing called "${U.esc($("input", box).value)}"</b><span>Try a lesson name, such as "slices", or an action, such as "hint".</span></div>`
      this.move(0, true)
    },
    move(n, jump) {
      const rows = $$("#palette .pal-i")
      if (!rows.length) return
      this.active = (n + rows.length) % rows.length
      const row = rows[this.active]
      rows.forEach((x) => x.setAttribute("aria-selected", x === row))
      $("#palette input").setAttribute("aria-activedescendant", row.id)
      const hl = $("#palette .pal-hl")
      hl.classList.toggle("is-jump", Boolean(jump))
      hl.style.setProperty("--y", `${row.offsetTop}px`)
      hl.style.setProperty("--h", `${row.offsetHeight}px`)
      if (!jump || n === 0) row.scrollIntoView({ block: "nearest" })
      if (n === 0) $("#palette .pal-list").scrollTop = 0
    },
    pick(n) {
      const e = this.found?.[n]?.e
      if (!e) return
      $("#palette").close()
      if (e.go) U.go(e.go)
      else U.act(e.run)
    },
  }

  // --- Tooltips: one element that moves from target to target ------------------------------------------
  let tipTimer, tipFor = null
  const tip = (target) => {
    clearTimeout(tipTimer)
    const el = $("#tip")
    if (!target) { tipFor = null; tipTimer = setTimeout(() => el.classList.remove("is-on"), 60); return }
    const show = () => {
      tipFor = target
      const [text, key] = target.dataset.tip.split("|")
      const was = el.classList.contains("is-on")
      el.innerHTML = `${text}${key ? `<kbd>${U.keys(key)}</kbd>` : ""}`
      const r = target.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight
      const side = target.dataset.tipSide
      const x = side === "right" ? r.right + 10 : side === "left" ? r.left - w - 10 : r.left + r.width / 2 - w / 2
      const y = side ? Math.min(r.top + r.height / 2, innerHeight / 2) - h / 2 : r.bottom + 8 + h > innerHeight ? r.top - h - 8 : r.bottom + 8
      el.classList.toggle("is-jump", !was)
      el.style.setProperty("--x", `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`)
      el.style.setProperty("--y", `${y}px`)
      void el.offsetWidth
      el.classList.add("is-on")
    }
    tipTimer = setTimeout(show, $("#tip").classList.contains("is-on") ? 0 : 320)
  }
  document.addEventListener("pointerover", (e) => { if (e.pointerType === "touch") return; const t = e.target.closest?.("[data-tip]"); if (t !== tipFor) tip(t) })
  document.addEventListener("focusin", (e) => { const t = e.target.closest?.("[data-tip]"); if (t?.matches(":focus-visible")) tip(t); else if (tipFor) tip(null) })
  document.addEventListener("pointerdown", () => { clearTimeout(tipTimer); tipFor = null; $("#tip").classList.remove("is-on") })

  /** Counts a number up to its value. */
  U.count = (el, to, from = 0, ms = 600) => {
    if (!el) return
    if (U.calm() || from === to) { el.textContent = to; return }
    const start = performance.now()
    const id = (el.countId = (el.countId ?? 0) + 1)
    const step = (now) => {
      if (el.countId !== id) return
      const t = Math.min(1, (now - start) / ms)
      el.textContent = Math.round(from + (to - from) * (1 - (1 - t) ** 3))
      if (t < 1) requestAnimationFrame(step)
    }
    el.textContent = from
    requestAnimationFrame(step)
  }

  /** Tabs and segmented controls: one thumb that slides under the chosen item. */
  U.pick = (list, el) => {
    for (const b of $$("[role=tab],[role=radio]", list)) b.setAttribute(b.getAttribute("role") === "tab" ? "aria-selected" : "aria-checked", b === el)
    list.style.setProperty("--x", `${el.offsetLeft}px`)
    list.style.setProperty("--w", `${el.offsetWidth}px`)
  }
  document.addEventListener("keydown", (e) => {
    const tab = e.target.closest?.("[role=tab]")
    if (!tab || !["ArrowLeft", "ArrowRight"].includes(e.key)) return
    const all = $$("[role=tab]", tab.closest("[role=tablist]"))
    const next = all[(all.indexOf(tab) + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length]
    next.focus()
    next.click()
  })

  const menu = (box) => {
    for (const m of $$(".me")) { const on = m === box; m.classList.toggle("is-open", on); $("button", m).setAttribute("aria-expanded", on); $(".me-menu", m).inert = !on }
    if (box) $(".me-menu [aria-checked=true], .me-menu button", box).focus({ preventScroll: true })
  }
  const reset = () => { Object.assign(state, { solved: false, finished: false, hint: 0, q: 0 }); d.reset?.() }
  const fix = () => {
    if (state.view !== "exercise") return
    d.editor.set(U.solution, U.solution.indexOf("fib(n - 2)") + 10 - (state.vim ? 1 : 0))
    d.edited?.()
  }
  U.fix = fix
  const acts = {
    theme: () => U.setTheme(),
    vim: () => { state.vim = !state.vim; $("#p-vim").setAttribute("aria-pressed", state.vim); for (const b of $$("[data-act=vim]")) b.setAttribute("aria-checked", state.vim); d.editor.vim(state.vim); d.vimmed?.(state.vim) },
    settings: () => { menu(null); $("#settings").showModal() },
    signout: () => { menu(null); U.toast("The prototype has no account to sign out of.") },
    profile: (el) => menu(el.parentElement.classList.contains("is-open") ? null : el.parentElement),
    light: () => { menu(null); if (theme() !== "light") U.setTheme("light") },
    dark: () => { menu(null); if (theme() !== "dark") U.setTheme("dark") },
    system: () => { menu(null); const t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; if (theme() !== t) U.setTheme(t) },
    credits: (el) => { const box = el.closest(".cred"); const open = box.classList.toggle("is-open"); el.setAttribute("aria-expanded", open); el.textContent = open ? "Close" : "What changed"; $(".cred-more", box).inert = !open },
    solution: () => $("#solution").showModal(),
    "use-solution": () => { const mine = d.editor.code; $("#solution").close(); fix(); U.back = mine; U.toast("The solution replaced your code.", ["Undo", "undo"]) },
    undo: () => { $("#toast").classList.remove("is-on"); d.editor.set(U.back ?? U.attempt, U.attemptAt); d.edited?.() },
    palette: () => palette.open(),
    close: (el) => el.closest("dialog").close(),
    hint: () => { if (state.hint < U.hints.length) { state.hint += 1; d.hint(state.hint) } },
    run: () => d.run(),
    check: () => d.check(),
    next: () => d.next(),
    other: () => U.toast("Only steps 5 and 6 are built in this prototype."),
    lesson: () => U.toast("Only lessons 2 and 3 open in this prototype."),
  }
  U.act = (name, el) => (acts[name] ?? d.acts?.[name])?.(el)
  document.addEventListener("click", (e) => {
    const item = e.target.closest(".pal-i")
    if (item) return palette.pick(+item.dataset.n)
    const go = e.target.closest("[data-go]")
    if (go) { e.preventDefault(); return U.go(go.dataset.go, go.dataset.kind) }
    const act = e.target.closest("[data-act]")
    if (act) { e.preventDefault(); return U.act(act.dataset.act, act) }
    if (!e.target.closest(".me")) menu(null)
    if (e.target.id === "p-theme") U.setTheme()
    if (e.target.id === "p-vim") acts.vim()
    if (e.target.id === "p-calm") setCalm(!root.hasAttribute("data-calm"))
    if (e.target.id === "p-fix") { if (state.view !== "exercise") U.go("exercise"); fix() }
    if (e.target.id === "p-load") load()
    if (e.target.id === "p-reset") { reset(); U.go(state.view, "same") }
    if (e.target.matches("dialog")) e.target.close()
  })
  document.addEventListener("input", (e) => { if (e.target.closest("#palette")) palette.draw() })
  document.addEventListener("pointermove", (e) => { const row = e.target.closest?.(".pal-i"); if (row && +row.dataset.n !== palette.active) palette.move(+row.dataset.n) })
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return $("#palette").open ? $("#palette").close() : palette.open() }
    if ($("#palette").open) {
      if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) { e.preventDefault(); palette.move(palette.active + 1) }
      if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) { e.preventDefault(); palette.move(palette.active - 1) }
      if (e.key === "Enter") { e.preventDefault(); palette.pick(palette.active) }
      return
    }
    const open = $(".me.is-open")
    if (open && e.key === "Escape") { menu(null); $("button", open).focus() }
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); const all = $$(".me-menu button", open); all[(all.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus() }
    if (!["exercise", "explainer"].includes(state.view) || e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    if (state.view === "explainer") return d.run()
    if (e.shiftKey) state.solved && d.canGoOn?.() ? d.next() : d.check()
    else d.run()
  })
  d.mount()
  U.vars()
  setCalm(media.matches)
  media.addEventListener("change", () => setCalm(media.matches))
  paintTheme(query.get("theme") ?? theme())
  d.editor.vim(true)
  const view = location.hash.slice(1).split("?")[0]
  state.view = views.includes(view) ? view : "home"
  root.dataset.view = state.view
  for (const el of $$("[data-view]:not(html)")) el.hidden = el.dataset.view !== state.view
  for (const b of $$("#proto [data-go]")) b.setAttribute("aria-current", b.dataset.go === state.view)
  d.enter?.(state.view, "load")
}
// Command on a Mac, and on an iPad or iPhone with a keyboard. Vim's own Ctrl keys stay Ctrl there.
const mac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform)
const macKeys = { "Ctrl ↵": "⌘ ↵", "Ctrl ⇧ ↵": "⇧ ⌘ ↵", "Ctrl K": "⌘ K", "Ctrl+Enter": "⌘ ↵", "Ctrl+Shift+Enter": "⇧ ⌘ ↵" }
U.keys = (keys) => (mac && macKeys[keys]) || keys
U.profile = () => `<div class="me"><button class="me-btn" data-act="profile" data-tip="Your profile" aria-haspopup="menu" aria-expanded="false" aria-label="Your profile">${U.icon("person")}</button><div class="me-menu" role="menu" inert><button role="menuitem" data-act="settings">${U.icon("gear")}Settings</button><div class="me-themes" role="group" aria-label="Theme"><button role="menuitemradio" data-act="light" aria-checked="false">${U.icon("sun")}Light</button><button role="menuitemradio" data-act="dark" aria-checked="false">${U.icon("moon")}Dark</button><button role="menuitemradio" data-act="system" aria-checked="false">${U.icon("screen")}System</button></div><button role="menuitem" data-act="signout">${U.icon("out")}Sign out</button></div></div>`
U.searchBtn = () => `<button class="find" data-act="palette" aria-label="Search lessons, steps and actions">${U.icon("search")}<span class="w">Search</span><kbd>${U.keys("Ctrl K")}</kbd></button>`
U.logo = (cls = "logo") => `<svg class="${cls}" viewBox="0 0 832 156" role="img" aria-label="umilka"><g transform="scale(11.15) translate(-2 -2)"><path class="l-u" d="M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z"/><path class="l-run" d="M11 2l6.4 4.3-6.4 4.3z"/></g><path class="l-u" transform="translate(228)" d="M0 44h25v68a20 20 0 0 0 40 0V44h25v110H45a45 45 0 0 1-45-45z M114 44h106a39 39 0 0 1 39 39v71h-25V83.5a17.5 17.5 0 0 0-35 0V154h-25V83.5a17.5 17.5 0 0 0-35 0V154h-25z M283 44h25v110h-25zM283 0h25v25h-25z M332 0h25v112a20 20 0 0 0 20 20h9v22h-9a45 45 0 0 1-45-45z M403 0h25v86l35-42h31l-37 46 42 64h-30l-29-44-12 14v30h-25z M604 44v110h-47a45 45 0 0 1-45-45V89a45 45 0 0 1 45-45zM558 66a21 21 0 0 0-21 21v24a21 21 0 0 0 42 0V87a21 21 0 0 0-21-21z"/></svg>`
U.mark = (cls = "mark") => `<svg class="${cls}" viewBox="0 0 18 18" aria-hidden="true"><path class="l-u" d="M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z"/><path class="l-run" d="M11 2l6.4 4.3-6.4 4.3z"/></svg>`
U.icon = (name) => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="${{
  check: "M3 8.5l3.4 3.4L13 4.8", cross: "M4 4l8 8M12 4l-8 8", right: "M3 8h10M9 4l4 4-4 4", left: "M13 8H3M7 4L3 8l4 4",
  sun: "M8 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6zM8 1.2v1.4M8 13.4v1.4M1.2 8h1.4M13.4 8h1.4M3.2 3.2l1 1M11.8 11.8l1 1M12.8 3.2l-1 1M4.2 11.8l-1 1",
  moon: "M13.2 9.6A5.6 5.6 0 016.4 2.8a5.6 5.6 0 106.8 6.8z", key: "M2 4.5h12v7H2zM5 9.5h6M4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01",
  bulb: "M6 12.2h4M6.6 14h2.8M8 2a4 4 0 00-2.3 7.3c.4.3.6.7.6 1.2h3.4c0-.5.2-.9.6-1.2A4 4 0 008 2z", eye: "M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8zM8 6.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z",
  person: "M8 2.4a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6zM2.8 13.6c.5-2.6 2.6-4 5.2-4s4.7 1.4 5.2 4",
  gear: "M2.5 5h6.5M12 5h1.5M2.5 11H4M7 11h6.5M9 5a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0M4 11a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0", screen: "M2 3h12v8H2zM6 13.5h4", out: "M6.5 2.8H3v10.4h3.5M6.5 8H14M11 5l3 3-3 3",
  back: "M10 3L5 8l5 5", lock: "M4.5 7V5.2a3.5 3.5 0 017 0V7M3.5 7h9v6.5h-9z", search: "M7 2.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9zM10.3 10.3L14 14",
}[name]}"/></svg>`
U.dialogs = (wrap = (x) => x) => `
<dialog id="settings" aria-labelledby="keys-t"><div class="dlg">${wrap(`<h2 id="keys-t">Settings</h2><button class="sw" role="switch" aria-checked="true" data-act="vim"><span><b>Vim mode</b><small>In every editor, on every device you sign in on</small></span><i></i></button><h3>Keys in Vim mode</h3><dl>${U.vimKeys.map(([k, v]) => `<div><dt><kbd>${U.keys(k)}</kbd></dt><dd>${v}</dd></div>`).join("")}</dl><div class="dlg-foot"><button class="btn" data-act="close">Close</button></div>`)}</div></dialog>
<dialog id="solution" aria-labelledby="sol-t"><div class="dlg">${wrap(`<h2 id="sol-t">Show the solution?</h2><p>It replaces your code. You can undo that, and the step still counts once the checks pass.</p><div class="dlg-foot"><button class="btn" data-act="close">Keep trying</button><button class="btn btn-main" data-act="use-solution">Show the solution</button></div>`)}</div></dialog>
<dialog id="palette" aria-label="Search lessons, steps and actions"><div class="dlg pal"><div class="pal-in">${U.icon("search")}<input type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" placeholder="Lesson, step or action" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div><div class="pal-list" id="pal-list" role="listbox"></div><div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span></div></div></dialog>
<div id="tip" role="tooltip"></div><div id="toast" role="status"></div><div id="live" class="sr" role="status"></div>`
