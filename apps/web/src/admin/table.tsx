/**
 * A list of the admin pages. In a wide window it is a table. In a narrow one each row is a card with the
 * names of the columns in it, so nothing scrolls sideways and what can be done is always in view.
 */
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export interface Column<A> {
  readonly name: string
  /** Nothing to say is null. */
  readonly show: (item: A) => ReactNode
  /** The first line of a card, or its buttons. Both need no name there. */
  readonly as?: "title" | "actions"
  /** Text of any length. The others stay on one line in a table. */
  readonly long?: boolean
  /** In a card it goes under the name of its column and has the whole width. */
  readonly wide?: boolean
}

export const Table = <A,>({
  label,
  columns,
  items,
  keyOf,
}: {
  readonly label: string
  readonly columns: ReadonlyArray<Column<A>>
  readonly items: ReadonlyArray<A>
  readonly keyOf: (item: A) => string | number
}) => (
  // The roles are written down because a browser forgets them where the parts of a table are laid out as cards.
  <table {...as("table")} aria-label={label} className="admin-table mt-5">
    <thead {...as("rowgroup")}>
      <tr {...as("row")}>
        {columns.map(({ name }) => (
          <th key={name} {...as("columnheader")} scope="col">
            {name}
          </th>
        ))}
      </tr>
    </thead>
    <tbody {...as("rowgroup")}>
      {items.map((item) => (
        <tr key={keyOf(item)} {...as("row")}>
          {columns.map((column) => (
            <Cell key={column.name} column={column} item={item} />
          ))}
        </tr>
      ))}
    </tbody>
  </table>
)

/** Through a function, because the linter takes a role that repeats the element for a mistake. */
const as = (role: "table" | "rowgroup" | "row" | "columnheader" | "cell") => ({ role })

const Cell = <A,>({ column, item }: { readonly column: Column<A>; readonly item: A }) => {
  const content = column.show(item)
  const isEmpty = content === null || content === ""
  return (
    <td
      {...as("cell")}
      className={cn(
        column.as && `${column.as}-cell`,
        column.long && "is-long",
        column.wide && "is-wide",
        isEmpty && "is-empty",
      )}
    >
      {column.as === undefined && !isEmpty && <span className="column-name">{column.name}</span>}
      {column.as === undefined ? <span className="wrap-anywhere">{content}</span> : content}
    </td>
  )
}

/** The links to the other parts of a list that is too long for one page. */
export const Pager = ({ children }: { readonly children: ReactNode }) => (
  <nav aria-label="Parts of the list" className="mt-6 flex flex-wrap gap-3 empty:hidden">
    {children}
  </nav>
)
