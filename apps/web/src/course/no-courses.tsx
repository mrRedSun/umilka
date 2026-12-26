/** In the place of a page about courses, on a server that has none. */
import { Message } from "../components/shell.tsx"

export const NoCourses = () => (
  <Message title="No courses yet">
    <p>Courses appear here once they are published.</p>
  </Message>
)
