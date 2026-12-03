// `slice_as_chunks` is the one library feature these modules use
// that this pinned toolchain still gates; the opt-in lives here
// so the vendored modules stay byte-identical to upstream.
#![feature(slice_as_chunks)]
#[path = "integration/support.rs"]
mod support;
#[path = "integration/rules.rs"]
mod rules;
#[path = "integration/battlefield_arrival_controller.rs"]
mod battlefield_arrival_controller;
#[path = "integration/silver_surfer_damaged_player_forced_attack.rs"]
mod silver_surfer_damaged_player_forced_attack;
#[path = "integration/adventure_graveyard_death_grant.rs"]
mod adventure_graveyard_death_grant;
#[path = "integration/absolute_virtue_two_headed_giant.rs"]
mod absolute_virtue_two_headed_giant;
#[path = "integration/protection_typed_quality.rs"]
mod protection_typed_quality;
#[path = "integration/two_player_terminal_board_preserved_11477.rs"]
mod two_player_terminal_board_preserved_11477;
#[path = "integration/prahv_conditional_restrictions.rs"]
mod prahv_conditional_restrictions;
#[path = "integration/sages_reverie.rs"]
mod sages_reverie;
#[path = "integration/umbris_fear_manifest.rs"]
mod umbris_fear_manifest;
#[path = "integration/display_of_power_copies_each_target.rs"]
mod display_of_power_copies_each_target;
#[path = "integration/creeping_inn_attack_exile_life.rs"]
mod creeping_inn_attack_exile_life;
#[path = "integration/negative_zone_portal_exiled_creature_count.rs"]
mod negative_zone_portal_exiled_creature_count;
#[path = "integration/for_each_player_target_fanout.rs"]
mod for_each_player_target_fanout;
#[path = "integration/flames_of_the_blood_hand_unpreventable_damage.rs"]
mod flames_of_the_blood_hand_unpreventable_damage;
#[path = "integration/thorin_reflexive_attach.rs"]
mod thorin_reflexive_attach;
#[path = "integration/journey_to_the_lost_city_die_row_reach.rs"]
mod journey_to_the_lost_city_die_row_reach;
#[path = "integration/search_tracked_set_delivery.rs"]
mod search_tracked_set_delivery;
#[path = "integration/damage_each_player_source.rs"]
mod damage_each_player_source;
