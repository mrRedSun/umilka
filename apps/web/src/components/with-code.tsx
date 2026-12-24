/** One line of plain text with `code` in backticks: compiler messages and attribution notes. */
export const WithCode = ({ children }: { readonly children: string }) =>
  children.split("`").map((part, index) =>
    index % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the text never changes
      <code key={index} className="font-mono text-[0.94em]">
        {part}
      </code>
    ) : (
      part
    ),
  )
