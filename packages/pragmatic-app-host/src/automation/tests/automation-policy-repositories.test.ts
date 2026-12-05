import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { AutomationCeiling } from '../automation-ceiling.js'
import { AutomationPolicy } from '../automation-policy.js'
import { InMemoryAutomationPolicyRepository } from '../automation-policy-repository.js'
import type { IAutomationPolicyRepository } from '../automation-policy-repository.js'
import { SqlAutomationPolicyRepository } from '../sql-automation-policy-repository.js'

class PolicyRepositoryFixture
{
    public static Sample(enabled: boolean, level: AutomationCeiling, by: string): AutomationPolicy
    {
        return new AutomationPolicy(enabled, [{ ActionId: 'tenant.hive.restart', Principal: '*', Level: level }], 400_000, 4_000_000, by, new Date(Date.UTC(2026, 11, 5)))
    }

    public static Register(label: string, open: () => Promise<IAutomationPolicyRepository>): void
    {
        const F = PolicyRepositoryFixture
        test(`${label}: Load returns the default when nothing is stored`, async () =>
        {
            assert.deepEqual(await (await open()).Load(), AutomationPolicy.Default())
        })

        test(`${label}: Save then Load returns the saved policy`, async () =>
        {
            const repository = await open()
            const saved = F.Sample(false, AutomationCeiling.Supervised, 'op@example.com')
            await repository.Save(saved)
            assert.deepEqual(await repository.Load(), saved)
        })

        test(`${label}: a second Save overwrites the first`, async () =>
        {
            const repository = await open()
            await repository.Save(F.Sample(false, AutomationCeiling.Supervised, 'a@example.com'))
            const second = F.Sample(true, AutomationCeiling.None, 'b@example.com')
            await repository.Save(second)
            assert.deepEqual(await repository.Load(), second)
        })
    }
}

PolicyRepositoryFixture.Register('InMemoryAutomationPolicyRepository', () => Promise.resolve(new InMemoryAutomationPolicyRepository()))

SqlTestSessions.Describe('SqlAutomationPolicyRepository', (makeSession, backend) =>
{
    PolicyRepositoryFixture.Register(backend, async () => await SqlAutomationPolicyRepository.Open(await makeSession()))
})
