/** The stitches of what was not right come off. Only for the eye: the words beside them say it. */
const loose = Array.from({ length: 9 }, (_, index) => index)

export const FallingStitches = () => (
  <span aria-hidden="true" className="falling">
    {loose.map((index) => (
      <i key={index} />
    ))}
  </span>
)
