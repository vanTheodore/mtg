export type ComboWindow = "early_game" | "late_game";

/** Mirrors the engine's `ComboDeclaration` (internally tagged on `kind`). */
export type ComboDeclaration =
  | { kind: "undeclared" }
  | { kind: "none_intended" }
  | { kind: "intended"; window: ComboWindow | null };
