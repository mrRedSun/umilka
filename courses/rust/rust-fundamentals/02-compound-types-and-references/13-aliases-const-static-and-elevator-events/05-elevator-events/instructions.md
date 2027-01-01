Create a data structure for the events in an elevator control system. The starter has a function for
each event, still without a body, and the beginning of the type `Event`. Add the variants that are
missing, and any other type they need, then let each function return its event. Use
`#[derive(Debug)]` so that the types can be printed with `{:?}`.

This exercise only creates and fills data structures, so that `main` runs. Getting data back out
of them comes in the next module.

The checks compare what `{:?}` prints, so take the names from this output of the finished `main`:

```text
A ground floor passenger has pressed the up button: ButtonPressed(LobbyCall(Up, 0))
The car has arrived on the ground floor: CarArrived(0)
The car door opened: CarDoorOpened
A passenger has pressed the 3rd floor button: ButtonPressed(CarFloor(3))
The car door closed: CarDoorClosed
The car has arrived on the 3rd floor: CarArrived(3)
```

The `#![allow(dead_code)]` at the top is needed because the program only prints its events. The
compiler does not count that as using their fields, and would warn about every one.
