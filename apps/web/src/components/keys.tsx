/** The keys of a shortcut, as they are on the learner's own keyboard (lib/keyboard.ts). */
import { Fragment } from "react"
import { combinationsOf, type Shortcut } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"

export const Keys = ({ of }: { readonly of: Shortcut }) =>
  combinationsOf(of, useVisitor().keyboard).map(({ shown, spoken }, index) => (
    <Fragment key={shown}>
      {index > 0 && ", "}
      <kbd className="whitespace-nowrap font-mono">
        {shown === spoken ? (
          shown
        ) : (
          <>
            <span aria-hidden="true">{shown}</span>
            <span className="sr-only">{spoken}</span>
          </>
        )}
      </kbd>
    </Fragment>
  ))
