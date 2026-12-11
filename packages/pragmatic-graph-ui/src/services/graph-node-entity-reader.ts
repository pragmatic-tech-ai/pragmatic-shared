import type { EntityReader } from '@pragmatic-tech-ai/todl'
import type { Scalar } from '@pragmatic-tech-ai/todl'
import type { GraphEdgeData, GraphNodeData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'

// Reads one graph node (and its edges) through todl's EntityReader seam, so a package VM factory
// that takes a ReflectedEntity can be built from graph data. Reference targets are the To ids of
// this node's outgoing edges of the member's relationship type.
export class GraphNodeEntityReader implements EntityReader
{
    public constructor(
        private readonly node: GraphNodeData,
        private readonly edges: readonly GraphEdgeData[])
    {
    }

    public get id(): string
    {
        return this.node.Id;
    }

    public get concept(): string
    {
        return this.node.Concept ?? '';
    }

    public field(name: string): Scalar | undefined
    {
        return this.node.Properties[name];
    }

    public fieldNames(): readonly string[]
    {
        return Object.keys(this.node.Properties);
    }

    public targets(member: string): readonly string[]
    {
        return this.edges.filter(edge => edge.From === this.node.Id && edge.Type === member).map(edge => edge.To);
    }
}
