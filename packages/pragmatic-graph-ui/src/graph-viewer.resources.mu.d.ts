// Types for the mural compiler's graph-viewer.resources.mu.js (generated from graph-viewer.resources.mu by
// scripts/mu-build.mjs compile; this declaration is hand-written and ships beside it in dist).
import { ResourceDictionary } from '@pragmatic-tech-ai/mural/runtime'

/** The graph viewer's views: merge into an application's resources (`merge GraphViewerResources`). */
export declare class GraphViewerResources extends ResourceDictionary
{
    private constructor(gate: symbol)

    /** A fresh dictionary holding the viewer's templates. */
    public static Clone(): GraphViewerResources
}
