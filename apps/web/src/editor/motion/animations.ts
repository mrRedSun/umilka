/**
 * What is drawn is moved by the browser's own animations, never by styles. They leave no trace in the
 * document, which CodeMirror watches for changes, and they end by themselves: when one is over, or
 * anything here goes wrong, what is left on screen is the editor as it really is.
 */

export const clock = (): number => Number(document.timeline.currentTime ?? 0)

/** Animations that began at one moment and can step aside while the editor measures itself. */
export class Animations {
  #all: Array<Animation> = []
  #start = 0
  #end = 0

  get running(): boolean {
    return this.#all.length > 0 && clock() < this.#end
  }

  /** Forgets what ran before. */
  begin(start: number, ms: number): void {
    this.stop()
    this.#start = start
    this.#end = start + ms
  }

  add(element: Element, frames: Array<Keyframe>, easing = "linear"): void {
    const animation = element.animate(frames, { duration: this.#end - this.#start, easing })
    animation.startTime = this.#start
    this.#all.push(animation)
  }

  /** Everything where it really is, until `drop`. */
  lift(): void {
    for (const animation of this.#all) animation.cancel()
  }

  /** Back to where the motion would be by now. */
  drop(): void {
    if (!this.running) {
      this.stop()
      return
    }
    for (const animation of this.#all) {
      animation.play()
      animation.startTime = this.#start
    }
  }

  stop(): void {
    this.lift()
    this.#all = []
  }
}
