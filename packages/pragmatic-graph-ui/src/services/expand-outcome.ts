export enum ExpandOutcomeKind
{
    Applied,
    Empty,
    OverCap
}

// The result of GraphNavigation.Expand: neighbors were added, there were none, or the neighbor
// count exceeded the cap and nothing was applied (the caller offers a per-type expansion).
export type ExpandOutcome =
    | { Kind: ExpandOutcomeKind.Applied; Added: number }
    | { Kind: ExpandOutcomeKind.Empty }
    | { Kind: ExpandOutcomeKind.OverCap; Total: number }
