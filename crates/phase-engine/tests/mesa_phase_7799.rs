//! Exact upstream regression modules for the 7799 priority and shortcut changes.
#![recursion_limit = "512"]

#[path = "integration/support.rs"]
mod support;
#[path = "integration/fewer_stops_opponent_windows.rs"]
mod fewer_stops_opponent_windows;
#[path = "integration/precast_copy_shortcut.rs"]
mod precast_copy_shortcut;
#[path = "integration/turn_control_priority_softlock.rs"]
mod turn_control_priority_softlock;
#[path = "integration/two_headed_giant_teammate_priority.rs"]
mod two_headed_giant_teammate_priority;
