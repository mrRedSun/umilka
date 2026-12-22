/** Hostile diagrams and links: what must never reach a browser. */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { linkTarget } from "../src/links.ts"
import { compileMarkdown } from "../src/markdown.ts"
import { sanitizeSvg } from "../src/svg.ts"
import { rust } from "./support.ts"

const open = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
const svg = (inner: string) => `${open}${inner}</svg>`
const messages = (source: string) =>
  Result.match(sanitizeSvg(source), {
    onFailure: (problems) => problems.map((problem) => problem.message),
    onSuccess: (clean) => [`accepted: ${clean.svg}`],
  })

const refused: ReadonlyArray<readonly [string, string, string]> = [
  // Scripts and events
  ["a script", svg("<script>alert(1)</script>"), "the element <script> is not allowed"],
  ["a prefixed script", svg('<h:script xmlns:h="http://www.w3.org/1999/xhtml"/>'), "<h:script> is not allowed"],
  ["a load handler", svg('<rect onload="alert(1)"/>'), "event handlers are not allowed: remove onload"],
  ["an upper-case handler", svg('<rect ONCLICK="alert(1)"/>'), "event handlers are not allowed: remove ONCLICK"],
  ["a handler on the root", `${open.replace(">", ' onload="x()">')}</svg>`, "event handlers are not allowed"],
  ["an animation that sets href", svg('<set attributeName="href" to="javascript:alert(1)"/>'), "<set> is not allowed"],
  // Embedded documents
  ["foreignObject", svg("<foreignObject><body/></foreignObject>"), "<foreignObject> is not allowed"],
  ["an image", svg('<image href="https://example.com/x.png"/>'), "<image> is not allowed"],
  ["a link element", svg('<a href="https://example.com"><rect/></a>'), "<a> is not allowed"],
  // External references
  ["an external use", svg('<use href="https://example.com/s.svg#a"/>'), "may only point inside this file"],
  ["an external xlink:href", svg('<use xlink:href="other.svg#a"/>'), "may only point inside this file"],
  ["a data use", svg('<use href="data:image/svg+xml,x"/>'), "may only point inside this file"],
  ["a protocol-relative use", svg('<use href="//example.com/s.svg"/>'), "may only point inside this file"],
  ["an external paint server", svg('<rect fill="url(https://example.com/a#b)"/>'), "may only refer inside this file"],
  ["a second url", svg('<rect fill="url(#a) url(http://example.com)"/>'), "may only refer inside this file"],
  ["a quoted url", svg(`<rect fill="url('https://example.com')"/>`), "may only refer inside this file"],
  ["an image function", svg('<rect fill="image-set(x)"/>'), 'may not call "image-set("'],
  ["a data URL in a value", svg('<rect fill="data:x"/>'), "may not contain a URL"],
  // CSS
  ["a style element", svg("<style>@import url(https://example.com/a.css);</style>"), "<style> is not allowed"],
  ["a style attribute", svg(`<rect style="background:url(x)"/>`), "style is not allowed"],
  ["a CSS escape", svg('<rect fill="\\75 rl(https://example.com)"/>'), "may not contain backslashes or comments"],
  ["a CSS comment", svg('<rect fill="ur/**/l(x)"/>'), "may not contain backslashes or comments"],
  ["a stylesheet instruction", `<?xml-stylesheet href="x.css"?>${svg("")}`, "processing instructions are not allowed"],
  ["an instruction inside", svg("<?php x ?>"), "only elements and text are allowed"],
  // Entities and declarations
  ["a doctype", `<!DOCTYPE svg SYSTEM "https://example.com/x.dtd">${svg("")}`, "DOCTYPE declarations"],
  ["an internal entity", `<!DOCTYPE svg [<!ENTITY a "b">]>${svg("<text>&a;</text>")}`, "invalid XML"],
  ["an external entity", `<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]>${svg("&a;")}`, "invalid XML"],
  ["an encoded handler value", svg('<rect fill="&#117;rl(https://example.com)"/>'), "may only refer inside this file"],
  ["an encoded scheme", svg('<use href="&#106;avascript:alert(1)"/>'), "may only point inside this file"],
  // Shape
  ["another namespace for the root", '<svg xmlns="http://example.com" viewBox="0 0 1 1"/>', "the root element must be"],
  ["no namespace", '<svg viewBox="0 0 1 1"/>', "the root element must be"],
  ["not svg", "<html/>", "the root element must be"],
  ["a namespace further down", svg('<g xmlns="http://www.w3.org/1999/xhtml"/>'), "only the root may set xmlns"],
  ["no size", '<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>', "give the diagram a size"],
  ["stray text", svg("hello"), "text outside <text> is never shown"],
  ["CDATA script text", svg("<![CDATA[<script/>]]>"), "text outside <text> is never shown"],
  ["very deep nesting", svg("<g>".repeat(100) + "</g>".repeat(100)), "invalid XML"],
  ["broken XML", "<svg>", "invalid XML"],
]

describe("SVG sanitizer", () => {
  it.each(refused)("refuses %s", (_name, source, expected) => {
    expect(messages(source).join("\n")).toContain(expected)
    expect(Result.isFailure(sanitizeSvg(source))).toBe(true)
  })

  it("rewrites an allowed diagram from the tree, without comments", () => {
    const source = `<?xml version="1.0"?>\n<!-- note -->\n${open}\n  <!-- c --><defs><marker id="a"/></defs>\n  <path d="M0 0h1" marker-end="url(#a)"/><text x="1">a &lt;b&gt; &amp; <![CDATA[<script>]]></text>\n</svg>\n`
    const clean = Result.getOrThrow(sanitizeSvg(source))
    expect(clean).toEqual({
      width: 10,
      height: 10,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><defs><marker id="a"/></defs><path d="M0 0h1" marker-end="url(#a)"/><text x="1">a &lt;b&gt; &amp; &lt;script&gt;</text></svg>\n',
    })
  })

  it("keeps a carriage return a reference, so the output reads back the same", () => {
    const clean = Result.getOrThrow(sanitizeSvg(svg('<text aria-label="a&#13;b">c&#13;d</text>')))
    expect(clean.svg).toContain('<text aria-label="a&#13;b">c&#13;d</text>')
  })

  it("reports every problem with its line", () => {
    const source = `${open}\n<rect onload="a"/>\n<script/>\n</svg>`
    expect(Result.getFailure(sanitizeSvg(source))).toMatchObject({ value: [{ line: 2 }, { line: 3 }] })
  })

  it.prop(
    "accepted output is stable and holds no new markup",
    { label: Schema.String, text: Schema.String },
    ({ label, text }) => {
      const quote = (value: string) => Array.from(value, (c) => `&#${c.codePointAt(0)};`).join("")
      const first = sanitizeSvg(svg(`<text aria-label="${quote(label)}">${quote(text)}</text>`))
      if (Result.isFailure(first)) return
      expect(first.success.svg.match(/<[a-z]+/g)).toEqual(["<svg", "<text"])
      expect(Result.getOrThrow(sanitizeSvg(first.success.svg)).svg).toBe(first.success.svg)
    },
  )
})

const resolve = (kind: string, id: string) => (id === "known" ? `/${kind}/known` : null)

describe("links", () => {
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "java\tscript:alert(1)",
    " javascript:alert(1)",
    "vbscript:x",
    "data:text/html,x",
    "file:///etc/passwd",
    "mailto:a@example.com",
    "http://example.com",
    "HTTPS://example.com",
    "https:example.com",
    "https://",
    "https://user:pass@example.com",
    "https://example.com\\@evil.example",
    "https://exa mple.com",
    "//example.com",
    "/\\example.com",
    "/admin",
    "../x.md",
    "page.md",
    "#top",
    "lesson:unknown",
    "step:known?x=1",
    "",
  ])("refuses %j", (url) => {
    expect(Result.isFailure(linkTarget(url, resolve))).toBe(true)
  })

  it.each([
    ["https://doc.rust-lang.org/std/#macros", "https://doc.rust-lang.org/std/#macros"],
    ["lesson:known", "/lesson/known"],
    ["step:known", "/step/known"],
    ["/credits", "/credits"],
    ["/licenses/Apache-2.0.txt", "/licenses/Apache-2.0.txt"],
  ])("allows %s", (url, href) => {
    expect(linkTarget(url, resolve)).toEqual(Result.succeed(href))
  })

  it.each([
    "[x](<javascript:alert(1)>)",
    "[x](&#106;avascript:alert(1))",
    "[x]: javascript:alert(1)\n\n[x]",
    "<javascript:alert(1)>",
    "<a href='javascript:alert(1)'>x</a>",
    "text <img src=x onerror=alert(1)>",
    "<!-- comment -->",
    "![x](https://example.com/x.png)",
  ])("Markdown %j makes no link and is reported", (markdown) => {
    const { doc, problems } = compileMarkdown(markdown, {
      technology: rust,
      link: () => null,
      diagram: () => Result.fail("none"),
    })
    expect(problems).not.toEqual([])
    expect(JSON.stringify(doc)).not.toMatch(/"Link"|<a|<img/)
  })
})
