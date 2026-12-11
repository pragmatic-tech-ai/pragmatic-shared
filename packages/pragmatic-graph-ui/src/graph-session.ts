import { Observable, Signal } from '@pragmatic-tech-ai/mural/runtime'
import type { GraphData, GraphEdgeData, GraphNodeData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'

// GraphSession - the headless working set behind the graph viewer.
//
// Every node id carries a set of anchor tokens; a node is present iff that set is non-empty.
// Seed nodes hold the permanent SeedAnchor, an expansion anchors its nodes to the expanded
// source id, and merged / selected / hand-moved nodes hold the PinAnchor. Collapse(source)
// removes only that source's token (no cascade, so cycles terminate) and drops nodes left with
// no anchors; seed and pin anchors are never removed by Collapse. Edges are retained only
// while both endpoints are present.
export class GraphSession extends Observable
{
    private static readonly SeedAnchor = '\u0000seed'
    private static readonly PinAnchor = '\u0000pin'

    public readonly Changed = new Signal<void>()

    private readonly nodes = new Map<string, GraphNodeData>()
    private readonly anchors = new Map<string, Set<string>>()
    private readonly edges = new Map<string, GraphEdgeData>()
    private selectedId: string | undefined

    public get Nodes(): readonly GraphNodeData[]
    {
        return [...this.nodes.values()]
    }

    public get Edges(): readonly GraphEdgeData[]
    {
        return [...this.edges.values()].filter(e => this.nodes.has(e.From) && this.nodes.has(e.To))
    }

    public get SelectedId(): string | undefined
    {
        return this.selectedId
    }

    public Seed(data: GraphData): void
    {
        this.Add(data, GraphSession.SeedAnchor)
        this.Changed.emit()
    }

    public AddExpansion(sourceId: string, data: GraphData): void
    {
        this.Add(data, sourceId)
        this.Changed.emit()
    }

    public Merge(data: GraphData): void
    {
        this.Add(data, GraphSession.PinAnchor)
        this.Changed.emit()
    }

    public Collapse(sourceId: string): void
    {
        if (sourceId !== GraphSession.SeedAnchor && sourceId !== GraphSession.PinAnchor)
        {
            for (const [id, set] of [...this.anchors])
            {
                set.delete(sourceId)
                if (set.size === 0)
                {
                    this.anchors.delete(id)
                    this.nodes.delete(id)
                }
            }
            this.PruneEdges()
        }
        this.Changed.emit()
    }

    public Select(id: string | undefined): void
    {
        this.selectedId = id
        if (id !== undefined)
        {
            this.AddAnchor(id, GraphSession.PinAnchor)
        }
        this.Changed.emit()
    }

    public Pin(id: string): void
    {
        this.AddAnchor(id, GraphSession.PinAnchor)
        this.Changed.emit()
    }

    private Add(data: GraphData, anchor: string): void
    {
        for (const node of data.Nodes)
        {
            if (!this.nodes.has(node.Id))
            {
                this.nodes.set(node.Id, node)
            }
            this.AddAnchor(node.Id, anchor)
        }
        for (const edge of data.Edges)
        {
            this.edges.set(GraphSession.EdgeKey(edge), edge)
        }
    }

    // Anchors only a present node; an unknown id is ignored (Pin/Select of a node not in the set).
    private AddAnchor(id: string, anchor: string): void
    {
        if (!this.nodes.has(id))
        {
            return
        }
        let set = this.anchors.get(id)
        if (set === undefined)
        {
            set = new Set<string>()
            this.anchors.set(id, set)
        }
        set.add(anchor)
    }

    private PruneEdges(): void
    {
        for (const [key, edge] of [...this.edges])
        {
            if (!this.nodes.has(edge.From) || !this.nodes.has(edge.To))
            {
                this.edges.delete(key)
            }
        }
    }

    private static EdgeKey(edge: GraphEdgeData): string
    {
        return JSON.stringify([edge.From, edge.Type, edge.To])
    }
}
