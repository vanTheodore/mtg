//! UP-142 · selección dirigida del pin `37c8625b` (Phase 0.140.0).
//!
//! Cada módulo es un fichero ORIGINAL de Phase, copiado verbatim del tarball
//! del pin (mismos nombres, mismas fixtures, ninguna reimplementación), salvo
//! `archnemesis_you_attack_enchanted_player`, que es la copia podada que Mesa
//! ya retenía: el pin le añadió ocho pruebas que dependen de fixtures que Mesa
//! no conserva, y la copia podada sigue cubriendo el alcance de ataque.
//!
//! La agrupación es la de la auditoría del pin, no la de los nombres:
//!
//! 1. **Redirección parcial de daño** (CR 615, Harm's Way). El pin generaliza
//!    el lifelink del lote y cambia el orden APNAP de los supervivientes.
//! 2. **`CantBeAttacked`** (CR 506.3 + 508.1b/c). Estática nueva: un permanente
//!    —incluido phased out— deja de ser destino legal de ataque.
//! 3. **«Ataca solo» y alcance del ataque** (CR 506.6 y el aura de Archnemesis
//!    que se anexa al jugador atacante, CR 508.3e).
//! 4. **Contratos de copia**: instantáneas de objetivo cacheadas que sobreviven
//!    a la salida del permanente.
//!    `departure_completed_announcement_settlement` queda FUERA a propósito:
//!    sus 92 pruebas necesitan cartas (Donatello, Deathmark…) que Mesa podó de
//!    `tests/fixtures/integration_cards` (8.876 de las 9.317 del pin). Es una
//!    carencia de corpus, no una rotura del pin; se dice, no se relaja.
//! 5. **Contratos de selección**: `DigChoice` gana `public_keep_count`,
//!    `enter_with_counters`, `second_keep` y `prior_kept`, y el anuncio se
//!    conserva a través de una respuesta del par.
//! `pre_announcement_completion_settlement` (2 pruebas) queda fuera por lo
//! mismo: `add_real_card` exige «Kaervek the Merciless» y «Mogg Sentry», que no
//! están en el corpus podado.
//!
//! `dilemma_real_cards` queda FUERA también, y por la misma razón: siete de las
//! nueve cartas de dilema del pin (Sisko, Jett Reno, Garak, Lorca, Melkotian
//! Adjudicator, Obsidian Order Operative, Seven of Nine, Tell Me What You See)
//! no están en el corpus podado de Mesa. `FaceDilemma` está declarado como deuda
//! en `docs/UP-142.md`: el pin lo trae, Mesa no tiene cartas que lo disparen.

#[path = "integration/support.rs"]
mod support;
#[path = "integration/rules.rs"]
mod rules;

// 1. Redirección parcial de daño.
#[path = "integration/harms_way_redirect.rs"]
mod harms_way_redirect;

// 2. `CantBeAttacked`.
#[path = "integration/the_aetherspark_cant_be_attacked.rs"]
mod the_aetherspark_cant_be_attacked;

// 3. «Ataca solo» y alcance del ataque.
#[path = "integration/attacks_a_player_alone.rs"]
mod attacks_a_player_alone;
#[path = "integration/archnemesis_you_attack_enchanted_player.rs"]
mod archnemesis_you_attack_enchanted_player;

// 4. Contratos de copia.
#[path = "integration/cached_target_prompt_after_departure.rs"]
mod cached_target_prompt_after_departure;

// 5. Contratos de selección.
#[path = "integration/dig_private_prompt_redaction.rs"]
mod dig_private_prompt_redaction;
#[path = "integration/dig_announced_target_preservation.rs"]
mod dig_announced_target_preservation;

