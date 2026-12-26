/** What comes after the step in the card. */
import { Link } from "@tanstack/react-router"
import type { UpNext as Item } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { duration } from "../course/words.ts"
import { kindWords } from "../steps/types.ts"
import { ListPart, Row, RowArrow } from "./rows.tsx"

const NextRow = ({ courseId, item }: { readonly courseId: CourseId; readonly item: Item }) => (
  <Row className="grid-cols-[1fr_auto] @md:grid-cols-[minmax(0,1fr)_6rem_5rem_1.25rem]">
    <Link
      to="/learn/$courseId/$lessonId"
      params={{ courseId, lessonId: item.lessonId }}
      search={item._tag === "Step" ? { step: item.stepId } : {}}
      className="row-link @max-md:col-span-2"
    >
      {item.title}
    </Link>
    <span>{item._tag === "Step" ? kindWords[item.kind] : "Lesson"}</span>
    <span className="text-muted-foreground">{duration(item.minutes)}</span>
    <RowArrow className="@max-md:hidden" />
  </Row>
)

export const UpNext = ({ courseId, items }: { readonly courseId: CourseId; readonly items: ReadonlyArray<Item> }) =>
  items.length === 0 ? null : (
    <ListPart title="Up next">
      {items.map((item) => (
        <NextRow key={item._tag === "Step" ? item.stepId : item.lessonId} courseId={courseId} item={item} />
      ))}
    </ListPart>
  )
