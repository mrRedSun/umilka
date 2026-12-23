// Puts each direction together as one file: node tools/build.mjs [a b c]
import { readFileSync, statSync, writeFileSync } from "node:fs"

// Sizes are written in px for a 16 px root and shipped in rem, so everything grows with the window.
const fluid = (css) => css.split("\n").map((l) => (/^\s*@(media|container)/.test(l) ? l : l.replace(/(?<![\w-])(\d*\.?\d+)px/g, (m, v) => (+v >= 4 ? `${+(v / 16).toFixed(4)}rem` : m)))).join("\n")
const raw = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")
// C and C2 share their colours and the drawing of stitches: a line `//@include file` is replaced by that file.
const read = (f) => raw(f).replace(/^[ ]*(?:\/\/|\/\*)@include (\S+?)(?:\*\/)?$/gm, (_, part) => raw(`src/${part}`).trimEnd())
const fonts = {
  a: [["a-sans", "Sheet Sans"], ["a-mono", "Sheet Mono"]],
  b: [["b-code", "Buffer Code"], ["b-text", "Buffer Text"], ["b-head", "Buffer Head"], ["b-hand", "Buffer Hand"]],
  c: [["c-sans", "Cloth Sans"], ["c-mono", "Cloth Mono"], ["c-grid", "Cloth Grid"]],
  c2: [["c-sans", "Cloth Sans"], ["c-mono", "Cloth Mono"], ["c-grid", "Cloth Grid"]],
}
const names = { a: "umilka: Stack", b: "umilka: Buffer", c: "umilka: Sampler", c2: "umilka: Sampler, second version" }
const csp = "default-src 'none'; font-src data:; img-src data:; script-src 'unsafe-inline'; style-src-elem 'unsafe-inline'; style-src-attr 'none'"

for (const id of process.argv.length > 2 ? process.argv.slice(2) : ["a", "b", "c", "c2"]) {
  const faces = fonts[id].map(([file, family]) => {
    const data = readFileSync(new URL(`../fonts/${file}.woff2`, import.meta.url)).toString("base64")
    return `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${data}) format("woff2");font-weight:100 900;font-stretch:75% 125%;font-display:block}`
  }).join("\n")
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${names[id]}</title>
<style>
${faces}
${read("src/shell.css")}
${fluid(read(`src/${id}.css`))}
</style>
</head>
<body>
<header id="proto"></header>
<div id="app"></div>
<script>
${read("src/core.js")}
${read("src/shell.js")}
${read(`src/${id}.js`)}
</script>
</body>
</html>
`
  const out = new URL(`../${id}/index.html`, import.meta.url)
  writeFileSync(out, html)
  console.log(`${id}/index.html`, Math.round(statSync(out).size / 1024), "KB")
}
