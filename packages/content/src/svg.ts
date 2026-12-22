/**
 * SVG diagrams, sanitized by allowlist. The output is written from the parsed tree, never copied
 * from the input, so nothing the parser did not understand can reach a browser. Anything outside
 * the allowlist is an error rather than dropped: a diagram must not change silently.
 */
import { parseXml, XmlElement, XmlError, type XmlNode, XmlText } from "@rgrove/parse-xml"
import { Result } from "effect"

export interface SvgProblem {
  readonly message: string
  readonly line: number
}

export interface SanitizedSvg {
  readonly svg: string
  readonly width: number
  readonly height: number
}

const svgNamespace = "http://www.w3.org/2000/svg"
const xlinkNamespace = "http://www.w3.org/1999/xlink"

const elements: ReadonlySet<string> = new Set(
  (
    "svg g defs title desc path rect circle ellipse line polyline polygon text tspan marker " +
    "linearGradient radialGradient stop clipPath use"
  ).split(" "),
)
/** Elements whose text is shown or read out. Elsewhere only white space is allowed. */
const textElements: ReadonlySet<string> = new Set(["text", "tspan", "title", "desc"])
/** Elements that may point at another element of the same file. */
const referringElements: ReadonlySet<string> = new Set(["use", "linearGradient", "radialGradient"])

const attributes: ReadonlySet<string> = new Set(
  (
    "id class version viewBox preserveAspectRatio role aria-label aria-labelledby aria-hidden focusable " +
    "x y x1 y1 x2 y2 cx cy r rx ry fx fy width height d points transform " +
    "fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray " +
    "stroke-dashoffset stroke-opacity stroke-miterlimit opacity color visibility display " +
    "font-family font-size font-weight font-style text-anchor dominant-baseline letter-spacing " +
    "text-decoration dx dy rotate textLength lengthAdjust vector-effect paint-order shape-rendering " +
    "marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient " +
    "offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod " +
    "clip-path clip-rule clipPathUnits"
  ).split(" "),
)
/** Attributes read as words, not as CSS values. */
const proseAttributes: ReadonlySet<string> = new Set(["aria-label"])
const functions: ReadonlySet<string> = new Set([
  "url",
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "translate",
  "scale",
  "rotate",
  "matrix",
  "skewx",
  "skewy",
])

const localId = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const localReference = /^#[A-Za-z_][A-Za-z0-9_.-]*$/
const localUrl = /^url\(#[A-Za-z_][A-Za-z0-9_.-]*\)$/

/** Why an attribute cannot be kept, or null when it can. */
const attributeProblem = (element: string, name: string, value: string, isRoot: boolean): string | null => {
  if (name === "xmlns") {
    return isRoot && value === svgNamespace ? null : `only the root may set xmlns, to ${svgNamespace}`
  }
  if (name === "xmlns:xlink") {
    return isRoot && value === xlinkNamespace ? null : "only the root may declare xmlns:xlink, with its standard value"
  }
  if (name.toLowerCase().startsWith("on")) return `event handlers are not allowed: remove ${name}`
  if (name === "href" || name === "xlink:href") {
    if (!referringElements.has(element)) return `${name} is not allowed on <${element}>: remove it`
    return localReference.test(value) ? null : `${name} may only point inside this file, such as "#arrow"`
  }
  if (name === "style") return "style is not allowed: use presentation attributes such as fill and stroke"
  if (!attributes.has(name)) return `the attribute ${name} is not allowed: remove it`
  if (name === "id") return localId.test(value) ? null : `"${value}" is not an id: use letters, digits, - and _`
  if (proseAttributes.has(name)) return null

  // Presentation attributes are CSS values: escapes and comments would hide what they name.
  if (value.includes("\\") || value.includes("/*")) return `${name} may not contain backslashes or comments`
  if (/(?:javascript|data):/i.test(value)) return `${name} may not contain a URL`
  for (const [, word = ""] of value.matchAll(/([A-Za-z-]*)\s*\(/g)) {
    if (!functions.has(word.toLowerCase())) return `${name} may not call "${word}("`
  }
  if (/url\s*\(/i.test(value) && !localUrl.test(value.trim())) {
    return `${name} may only refer inside this file, such as url(#arrow)`
  }
  return null
}

/** A literal carriage return would be read back as a line feed, so it stays a reference. */
const escapeText = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;")
const escapeAttribute = (value: string): string =>
  escapeText(value).replaceAll('"', "&quot;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;")

/** A positive length in user units, or null for percentages, other units and nonsense. */
const length = (value: string | undefined): number | null => {
  const match = /^([0-9]+(?:\.[0-9]+)?)(?:px)?$/.exec(value?.trim() ?? "")
  const number = match === null ? 0 : Number(match[1])
  return number > 0 && number <= 10_000 ? number : null
}

const sizeOf = (root: XmlElement): { readonly width: number; readonly height: number } | null => {
  const { width, height, viewBox = "" } = root.attributes
  const box = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const [, , boxWidth = 0, boxHeight = 0] = box.length === 4 && box.every(Number.isFinite) ? box : []
  const given = { width: length(width), height: length(height) }
  const w = given.width !== null && given.height !== null ? given.width : length(String(boxWidth))
  const h = given.width !== null && given.height !== null ? given.height : length(String(boxHeight))
  return w === null || h === null ? null : { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }
}

export const sanitizeSvg = (text: string): Result.Result<SanitizedSvg, ReadonlyArray<SvgProblem>> => {
  let document: ReturnType<typeof parseXml>
  try {
    document = parseXml(text, { includeOffsets: true, preserveDocumentType: true, maxElementDepth: 64 })
  } catch (cause) {
    if (!(cause instanceof XmlError)) throw cause
    const message = `invalid XML: ${cause.message.split("\n")[0]}`
    return Result.fail([{ message, line: cause.line }])
  }

  const problems: Array<SvgProblem> = []
  const lineOf = (node: XmlNode) => text.slice(0, node.start).split("\n").length
  const report = (node: XmlNode, message: string) => problems.push({ message, line: lineOf(node) })

  const write = (element: XmlElement, isRoot: boolean, size: { width: number; height: number } | null): string => {
    const { name } = element
    if (!elements.has(name)) {
      report(element, `the element <${name}> is not allowed: remove it`)
      return ""
    }
    const kept: Array<readonly [string, string]> = []
    for (const [attribute, value] of Object.entries(element.attributes)) {
      const problem = attributeProblem(name, attribute, value, isRoot)
      if (problem !== null) report(element, problem)
      else if (!(isRoot && size !== null && (attribute === "width" || attribute === "height"))) {
        kept.push([attribute, value])
      }
    }
    if (isRoot && size !== null) kept.push(["width", `${size.width}`], ["height", `${size.height}`])

    const children = element.children.map((node) => {
      if (node instanceof XmlElement) return write(node, false, null)
      if (node instanceof XmlText) {
        if (textElements.has(name)) return escapeText(node.text)
        if (node.text.trim() !== "") report(node, `text outside <text> is never shown: move it or remove it`)
        return ""
      }
      report(node, "only elements and text are allowed: remove processing instructions")
      return ""
    })
    const open = `<${name}${kept.map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join("")}`
    const body = children.join("")
    return body === "" ? `${open}/>` : `${open}>${body}</${name}>`
  }

  for (const node of document.children) {
    if (!(node instanceof XmlElement)) {
      report(node, "DOCTYPE declarations and processing instructions are not allowed: remove them")
    }
  }
  const root = document.root
  if (root === null || root.name !== "svg" || root.attributes.xmlns !== svgNamespace) {
    problems.push({ message: `the root element must be <svg xmlns="${svgNamespace}">`, line: 1 })
    return Result.fail(problems)
  }
  const size = sizeOf(root)
  if (size === null) report(root, "give the diagram a size: add a viewBox, or width and height as numbers")
  const svg = write(root, true, size)
  return problems.length > 0 || size === null ? Result.fail(problems) : Result.succeed({ svg: `${svg}\n`, ...size })
}
