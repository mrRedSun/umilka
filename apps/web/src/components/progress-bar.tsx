/** The browser's own progress element, in our colours. The words next to it carry the meaning. */
export const ProgressBar = ({
  done,
  total,
  label,
}: {
  readonly done: number
  readonly total: number
  readonly label: string
}) => (
  <progress
    value={done}
    max={total}
    aria-label={label}
    className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-border [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-primary"
  />
)
