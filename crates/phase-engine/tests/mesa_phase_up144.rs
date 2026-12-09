//! Original upstream integration modules introduced in UP-144.
#![recursion_limit = "512"]

#[path = "integration/support.rs"]
mod support;

#[path = "integration/aura_co_entry_hosts.rs"]
mod aura_co_entry_hosts;
#[path = "integration/cleanup_and_priority_windows.rs"]
mod cleanup_and_priority_windows;
#[path = "integration/intervening_kicker_etb.rs"]
mod intervening_kicker_etb;
#[path = "integration/mass_reanimation_riders.rs"]
mod mass_reanimation_riders;
#[path = "integration/painbringer_exile_any_number.rs"]
mod painbringer_exile_any_number;
#[path = "integration/pako_fetch_counters.rs"]
mod pako_fetch_counters;
#[path = "integration/parapet_thrasher.rs"]
mod parapet_thrasher;
#[path = "integration/wash_away_cast_origin.rs"]
mod wash_away_cast_origin;
#[path = "integration/wrathful_any_target_exclusion.rs"]
mod wrathful_any_target_exclusion;
