import { Observable, ObservableCollection } from '@pragmatic-tech-ai/mural/runtime'
import type { GraphNodeData } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GenericDetailEntry } from './generic-detail-entry.js'

// The detail view model for a node whose concept has no registered presentation: its Label, Concept
// and Properties as a read-only list the generic property-sheet template renders. View-only.
export class GenericNodeDetail extends Observable
{
    public readonly Label: string
    public readonly Concept: string
    public readonly Entries: ObservableCollection<GenericDetailEntry>

    public constructor(node: GraphNodeData, includeProperties: boolean = true)
    {
        super()
        this.Label = node.Label
        this.Concept = node.Concept ?? ''
        this.Entries = new ObservableCollection<GenericDetailEntry>()
        if (includeProperties)
        {
            for (const [name, value] of Object.entries(node.Properties))
            {
                this.Entries.Add(new GenericDetailEntry(name, String(value)))
            }
        }
    }
}
