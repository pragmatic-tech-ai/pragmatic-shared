import { ServiceKey } from '@pragmatic-tech-ai/mural/runtime'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import type { ReflectedEntity } from '@pragmatic-tech-ai/todl'

// How one concept is presented: the template that renders its form (and optionally its list row)
// and the factory for the view model those templates bind to.
export interface IConceptPresentation
{
    readonly Concept: string;
    readonly FormTemplate: DataTemplate;
    readonly ListTemplate?: DataTemplate;
    CreateVm(entity: ReflectedEntity): object;
}

// Maps a concept id to its presentation. Resolution is an EXACT concept-id match: there is no
// subtype/base/prefix fallback, so an unknown (or null/empty) concept resolves to undefined and
// the caller falls back to its generic presentation. A later registration for the same concept
// replaces the earlier one.
export class ConceptPresentationRegistry
{
    public static readonly Key = new ServiceKey<ConceptPresentationRegistry>('ConceptPresentationRegistry');

    private readonly entries = new Map<string, IConceptPresentation>();

    public Register(entry: IConceptPresentation): void
    {
        this.entries.set(entry.Concept, entry);
    }

    public Resolve(concept: string | null): IConceptPresentation | undefined
    {
        if (!concept)
        {
            return undefined;
        }
        return this.entries.get(concept);
    }
}
