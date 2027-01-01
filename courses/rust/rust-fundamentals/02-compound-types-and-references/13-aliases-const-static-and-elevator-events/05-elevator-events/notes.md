- **Enums with data.** Variants can carry data: `CarArrived(Floor)` carries an integer, and
  `ButtonPressed(Button)` carries a `Button`, itself an enum. That lets `Event` represent a rich
  set of states in a type-safe way.
- **Type aliases.** `type Floor = i32` gives `i32` a name that says what it means. It helps the
  reader, but to the compiler `Floor` is still just an `i32`.
- **`#[derive(Debug)]`.** It generates the code that formats the enums for `{:?}`. Without it,
  the `fmt::Debug` trait would have to be implemented by hand.
- **Nested enums.** `Button` sits inside `Event::ButtonPressed`. Such layers are common in Rust
  for modelling a domain.

:::details{summary="More to explore"}
`Event::CarDoorOpened` is a unit variant, with no data, while `Event::CarArrived` is a tuple
variant.

`Button` could also have been two variants of `Event`, `LobbyCallButtonPressed` and
`CarFloorButtonPressed`. Both work; grouping related things, like buttons, can keep the code
tidier.
:::
