/**
 * The jump list behind Ctrl-O, Ctrl-I and ''. The library keeps one for the whole page, which would
 * send the cursor of one editor to a place in another. This one is per editor.
 */
import type { CodeMirrorV, Marker, Pos } from "@replit/codemirror-vim"

const size = 100

class Jumps {
  #marks: Array<Marker> = []
  #at = -1

  add(cm: CodeMirrorV, from: Pos, to: Pos): void {
    this.#marks.splice(this.#at + 1)
    const here = this.#marks.at(-1)?.find()
    if (here === undefined || here === null || here.line !== from.line || here.ch !== from.ch) {
      this.#marks.push(cm.setBookmark(from))
    }
    this.#marks.push(cm.setBookmark(to))
    for (const old of this.#marks.splice(0, this.#marks.length - size)) old.clear()
    this.#at = this.#marks.length - 1
  }

  /** The mark `offset` places away. One whose text was deleted is passed over. */
  #seek(offset: number): number {
    const step = Math.sign(offset)
    let at = Math.min(Math.max(this.#at + offset, 0), this.#marks.length - 1)
    while (this.#marks[at + step] !== undefined && this.#marks[at]?.find() === null) at += step
    return at
  }

  move(offset: number): Marker | undefined {
    this.#at = this.#seek(offset)
    return this.#marks[this.#at]
  }

  find(offset: number): Pos | null | undefined {
    return this.#marks[this.#seek(offset)]?.find()
  }
}

/** Takes the place of the library's list and has its shape. */
export const jumpLists = () => {
  const lists = new WeakMap<CodeMirrorV, Jumps>()
  const of = (cm: CodeMirrorV): Jumps => {
    const known = lists.get(cm) ?? new Jumps()
    lists.set(cm, known)
    return known
  }
  return {
    cachedCursor: undefined,
    add: (cm: CodeMirrorV, from: Pos, to: Pos) => of(cm).add(cm, from, to),
    move: (cm: CodeMirrorV, offset: number) => of(cm).move(offset),
    find: (cm: CodeMirrorV, offset: number) => of(cm).find(offset),
  }
}
