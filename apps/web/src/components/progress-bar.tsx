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
    className="block h-3 w-full appearance-none overflow-hidden rounded-full border-[1.5px] border-input bg-transparent [&::-moz-progress-bar]:bg-done-mark [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-done-mark"
  />
)
