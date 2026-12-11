import type { IDisposable } from '@pragmatic-tech-ai/todl-runtime'
import type { GraphSession } from '../graph-session.js'
import type { NodeDetailSurface } from './node-detail-surface.js'

// GraphDetailPresenter - drives the detail surface from the session's selection: when the selected
// node id changes to a node in the working set, the surface shows it. Clearing the selection leaves
// the surface as it was.
export class GraphDetailPresenter
{
    private subscription: IDisposable | undefined
    private lastSelectedId: string | undefined

    constructor(
        private readonly session: GraphSession,
        private readonly surface: NodeDetailSurface)
    {
    }

    // Idempotent. Reacts to every subsequent session change; also shows an already-selected node.
    public Bind(): void
    {
        if (this.subscription !== undefined)
        {
            return
        }
        this.subscription = this.session.Changed.subscribe(() => this.OnChanged())
        this.OnChanged()
    }

    public Dispose(): void
    {
        this.subscription?.dispose()
        this.subscription = undefined
    }

    private OnChanged(): void
    {
        const id = this.session.SelectedId
        if (id === this.lastSelectedId)
        {
            return
        }
        this.lastSelectedId = id
        const node = id === undefined ? undefined : this.session.Nodes.find(candidate => candidate.Id === id)
        if (node !== undefined)
        {
            void this.surface.ShowFor(node)
        }
    }
}
