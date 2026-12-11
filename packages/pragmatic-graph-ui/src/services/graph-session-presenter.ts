import type { IDisposable } from '@pragmatic-tech-ai/todl-runtime'
import type { IGraphLayout, NodeGeometry } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import type { GraphSession } from '../graph-session.js'
import type { GraphViewerDocument } from '../graph-viewer-document.js'
import { GraphBoardProjector } from './graph-board-projector.js'

// GraphSessionPresenter - binds a GraphSession's working set to a GraphViewerDocument's board.
// On every session Changed it clears the board, re-projects the session's nodes/edges through the
// same GraphBoardProjector the whole-graph path uses, and re-runs the layout with the geometry
// already on the board as `existing`, so placed nodes keep their positions across re-projections.
export class GraphSessionPresenter
{
    private subscription: IDisposable | undefined

    constructor(
        private readonly session: GraphSession,
        private readonly doc: GraphViewerDocument,
        private readonly layout: IGraphLayout)
    {
    }

    // Project the current working set and re-project on every subsequent change. Idempotent.
    public Bind(): void
    {
        if (this.subscription !== undefined)
        {
            return
        }
        this.subscription = this.session.Changed.subscribe(() => this.Project())
        this.Project()
    }

    public Dispose(): void
    {
        this.subscription?.dispose()
        this.subscription = undefined
    }

    private Project(): void
    {
        const nodes = this.session.Nodes
        const edges = this.session.Edges
        const existing = this.ReadExistingGeometry()
        this.doc.Nodes.Clear()
        this.doc.Connectors.Clear()
        new GraphBoardProjector().Project({ Nodes: [...nodes], Edges: [...edges] }, this.doc)
        for (const [id, box] of this.layout.Compute(nodes, edges, existing))
        {
            this.doc.SetNodeVisual(id, { left: box.Left, top: box.Top, w: box.Width, h: box.Height })
        }
        this.doc.MarkClean()
    }

    // Deliberate: collapsed nodes keep their visual in the document store, so a re-added node returns to its old position (stable layout). Prune stale visuals later only if save-file bloat matters.
    // Geometry of nodes currently on the board, read from the document's visual store.
    private ReadExistingGeometry(): Map<string, NodeGeometry>
    {
        const existing = new Map<string, NodeGeometry>()
        for (const node of this.session.Nodes)
        {
            const v = this.doc.GetNodeVisual(node.Id)
            if (v !== undefined)
            {
                existing.set(node.Id, { Left: v.left, Top: v.top, Width: v.w, Height: v.h })
            }
        }
        return existing
    }
}
