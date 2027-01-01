//! title: Events on other floors, going down
//! visibility: hidden
//! expect: passes
// Original to this course.
fn run() {
    assert_eq!(format!("{:?}", car_arrived(-1)), "CarArrived(-1)", "car_arrived(-1)");
    assert_eq!(
        format!("{:?}", lobby_call_button_pressed(5, Direction::Down)),
        "ButtonPressed(LobbyCall(Down, 5))",
        "lobby_call_button_pressed(5, Direction::Down)"
    );
    assert_eq!(format!("{:?}", car_floor_button_pressed(12)), "ButtonPressed(CarFloor(12))", "car_floor_button_pressed(12)");
}
