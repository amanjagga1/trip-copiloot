// ─── Core Domain Types ───────────────────────────────────────────────────────
// Sentinel dayIndex for nodes the user has expressed interest in but not yet
// committed to a specific day. Surfaced as a sibling "Unplanned" tab via
// PhaseOutput.extraTabs (it is NOT a value in TripPhase — phase stays
// temporal / mutually exclusive). Engines that drive actionability
// (whatNextEngine, timingEngine, adaptationEngine) ignore these nodes; they
// participate only in the Unplanned view until promoted via scheduleNode.
export const UNPLANNED_DAY = -2;
