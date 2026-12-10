import type { GraphData, GraphTarget, IGraphLayout, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphBoardProjector } from './graph-board-projector.js'
import type { GraphViewerDocument, IGraphRefresher } from '../graph-viewer-document.js'

// GraphProjection — binds a graph source and a layout to a target and knows how to (re)build a
// GraphViewerDocument from it: load the whole graph, project it, seed the computed positions.
// It is the document's refresher, so a manual Refresh re-pulls through the same path.
// Holds no document reference itself — the document it fills is passed in each time.
// Depends on the source and layout by their contract types only.
export class GraphProjection implements IGraphRefresher
{
    // Uniform node footprint written as each node visual's w/h. Content VMs carry no
    // geometry, so one size serves every node when the layout does not size them itself.
    private static readonly NodeWidth = 160
    private static readonly NodeHeight = 48

    constructor(
        private readonly source: IGraphSource,
        private readonly layout: IGraphLayout,
        private readonly target: GraphTarget)
    {
    }

    // Pull the whole graph once (used by the opener for the scale guard before any
    // document exists).
    public Load(): Promise<GraphData>
    {
        return this.source.LoadGraph(this.target)
    }

    // Replace a document's content with a projection of already-pulled data: clear the
    // old nodes/connectors, project the new graph, seed positions. SetNodeVisual
    // overwrites by id, so re-projecting a changed graph lands cleanly.
    public Apply(data: GraphData, doc: GraphViewerDocument): void
    {
        doc.Nodes.Clear()
        doc.Connectors.Clear()
        new GraphBoardProjector().Project(data, doc)
        const geometry = this.layout.Compute(data.Nodes, data.Edges)
        for (const [id, box] of geometry)
        {
            doc.SetNodeVisual(id, { left: box.Left, top: box.Top, w: box.Width, h: box.Height })
        }
        // Projecting adds connectors, which marks the storage-less document dirty;
        // clear it so the read-only viewer never shows unsaved changes.
        doc.MarkClean()
    }

    // Re-pull and re-project — the Refresh path (both view modes; there is no env
    // change push to the renderer, so Live is manual Refresh).
    public async Refresh(doc: GraphViewerDocument): Promise<void>
    {
        this.Apply(await this.Load(), doc)
    }
}
