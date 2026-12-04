//! UP-143 · selección íntegra del pin `48da1400ea8227b9412c7802c510a741d216e0f7` (Phase 0.140.0+35).
//!
//! Los treinta módulos de integración añadidos entre `37c8625b6ef5` y
//! `48da1400ea82` se incluyen verbatim, sin recortes ni exclusiones: el corpus
//! `tests/fixtures/integration_cards/*.jsonl` incorpora el delta exacto del
//! rango (43 altas + 15 refrescos) y las fixtures puntuales (`terminal_stack_*`,
//! `optional_loss_*`).
//!
//! Agrupación semántica auditada en `docs/UP-143.md`:
//! 1. Anexos y cláusulas relativas al huésped (`48da1400`, #11760, #11752).
//! 2. Resolución de pila, resultados de fizzle y frontera visual de P/T.
//! 3. Publicación de vida inicial/compartida y permisos de tope/exilio vinculado.
//! 4. Decisiones por jugador en zona pública/oculta y suspensión en votaciones.
//! 5. Disparos de entrada/muerte, condiciones intermedias y afinidad.

#![recursion_limit = "512"]

#[path = "integration/support.rs"]
mod support;
#[path = "integration/rules.rs"]
mod rules;

// 1. Anexos y cláusulas relativas al huésped.
#[path = "integration/attachment_relative_clause.rs"]
mod attachment_relative_clause;
#[path = "integration/unfinished_business_attach_host.rs"]
mod unfinished_business_attach_host;
#[path = "integration/attached_creature_end_step.rs"]
mod attached_creature_end_step;

// 2. Resolución de pila, fizzle y frontera visual de P/T.
#[path = "integration/fizzle_resolution_outcome.rs"]
mod fizzle_resolution_outcome;
#[path = "integration/pump_glow_boundary.rs"]
mod pump_glow_boundary;
#[path = "integration/cast_announcement_target_projection.rs"]
mod cast_announcement_target_projection;

// 3. Vida inicial/compartida y permisos de juego vinculado.
#[path = "integration/starting_life_publication.rs"]
mod starting_life_publication;
#[path = "integration/linked_play_provenance.rs"]
mod linked_play_provenance;
#[path = "integration/linked_play_trigger.rs"]
mod linked_play_trigger;
#[path = "integration/thundermane_dragon_cast_this_way_haste.rs"]
mod thundermane_dragon_cast_this_way_haste;
#[path = "integration/brainstealer_dragon_entrant_owner.rs"]
mod brainstealer_dragon_entrant_owner;

// 4. Decisiones por jugador en zona, refresco tras salida y votaciones.
#[path = "integration/typed_per_player_zone_choice.rs"]
mod typed_per_player_zone_choice;
#[path = "integration/multiplayer_object_choices.rs"]
mod multiplayer_object_choices;
#[path = "integration/departure_refreshes_open_zone_choice.rs"]
mod departure_refreshes_open_zone_choice;
#[path = "integration/vote_outcome_prompt_suspension.rs"]
mod vote_outcome_prompt_suspension;
#[path = "integration/optional_single_player_life_loss.rs"]
mod optional_single_player_life_loss;

// 5. Disparos de entrada/muerte, contadores, reemplazos, gramática de afinidad y miscelánea CR.
#[path = "integration/spell_entry_triggers.rs"]
mod spell_entry_triggers;
#[path = "integration/dies_journal_threshold.rs"]
mod dies_journal_threshold;
#[path = "integration/battlefield_departure_mana_value.rs"]
mod battlefield_departure_mana_value;
#[path = "integration/finality_optional_counters.rs"]
mod finality_optional_counters;
#[path = "integration/mid_ability_conditions.rs"]
mod mid_ability_conditions;
#[path = "integration/affinity_payload_grammar.rs"]
mod affinity_payload_grammar;
#[path = "integration/artifact_type_replacement.rs"]
mod artifact_type_replacement;
#[path = "integration/disturbing_conversion.rs"]
mod disturbing_conversion;
#[path = "integration/drown_in_the_loch.rs"]
mod drown_in_the_loch;
#[path = "integration/mirkwood_nurturer.rs"]
mod mirkwood_nurturer;
#[path = "integration/noble_heritage.rs"]
mod noble_heritage;
#[path = "integration/noncreature_or_subtype_spell.rs"]
mod noncreature_or_subtype_spell;
#[path = "integration/pucas_covenant.rs"]
mod pucas_covenant;
#[path = "integration/sporogenesis.rs"]
mod sporogenesis;
