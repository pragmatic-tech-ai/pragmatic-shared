import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import type { ReflectedEntity } from '@pragmatic-tech-ai/todl'
import { ConceptPresentationRegistry, type IConceptPresentation } from '../concept-presentation-registry.js'

// A minimal presentation entry: the registry only stores and retrieves it by Concept, so the
// templates and the VM factory are inert stand-ins.
class FakePresentation implements IConceptPresentation
{
    public readonly FormTemplate = {} as DataTemplate;

    public constructor(public readonly Concept: string)
    {
    }

    public CreateVm(_entity: ReflectedEntity): object
    {
        return {};
    }
}

describe('ConceptPresentationRegistry', () =>
{
    it('register_then_resolve_exact', () =>
    {
        const registry = new ConceptPresentationRegistry();
        const person = new FakePresentation('model.Person');
        const org = new FakePresentation('model.Org');
        registry.Register(person);
        registry.Register(org);
        assert.equal(registry.Resolve('model.Person'), person);
        assert.equal(registry.Resolve('model.Org'), org);
    })

    it('resolve_unknown_returns_undefined', () =>
    {
        const registry = new ConceptPresentationRegistry();
        registry.Register(new FakePresentation('model.Person'));
        assert.equal(registry.Resolve('model.Person.Sub'), undefined);
        assert.equal(registry.Resolve('model'), undefined);
        assert.equal(registry.Resolve('model.Missing'), undefined);
    })

    it('resolve_null_concept_returns_undefined', () =>
    {
        const registry = new ConceptPresentationRegistry();
        registry.Register(new FakePresentation('model.Person'));
        assert.equal(registry.Resolve(null), undefined);
        assert.equal(registry.Resolve(''), undefined);
    })

    it('last_registration_wins_per_concept', () =>
    {
        const registry = new ConceptPresentationRegistry();
        const first = new FakePresentation('model.Person');
        const second = new FakePresentation('model.Person');
        registry.Register(first);
        registry.Register(second);
        assert.equal(registry.Resolve('model.Person'), second);
    })
})
