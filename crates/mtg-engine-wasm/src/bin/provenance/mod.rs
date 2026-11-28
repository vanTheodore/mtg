//! Identity of the rules actually compiled into these native test harnesses.
#[derive(serde::Deserialize)]
struct Pin { commit: String }

pub fn engine_source() -> String {
    let pin: Pin = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"), "/../../docs/PHASE-UPSTREAM-PIN.json"
    ))).expect("Phase provenance manifest");
    format!("phase {}", pin.commit)
}
