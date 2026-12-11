// Plain, source-agnostic graph data a graph viewer renders. Decoupled from the wire cells a
// source reads and from whatever projects the data, so neither the DB shape nor the view leaks
// across the seam.

export interface GraphNodeData
{
    readonly Id: string;
    readonly Concept: string | null;
    readonly Label: string;
    readonly Properties: Record<string, string | number | boolean>;
}

export interface GraphEdgeData
{
    readonly From: string;
    readonly Type: string;
    readonly To: string;
}

export interface GraphData
{
    readonly Nodes: readonly GraphNodeData[];
    readonly Edges: readonly GraphEdgeData[];
}
