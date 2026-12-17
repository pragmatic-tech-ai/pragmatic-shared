import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { Approval, ApprovalStatus } from '../approval.js'
import { InMemoryApprovalRepository } from '../approval-repository.js'
import type { IApprovalRepository } from '../approval-repository.js'
import { SqlApprovalRepository } from '../sql-approval-repository.js'

class ApprovalRepoFixture
{
    public static readonly Now = new Date('2026-12-05T12:00:00.000Z')
    public static readonly Minute = 60_000
    public static readonly Day = 86_400_000

    public static At(offsetMs: number): Date
    {
        return new Date(ApprovalRepoFixture.Now.getTime() + offsetMs)
    }

    public static Pending(id: string, submittedOffsetMs: number, expiresOffsetMs: number, principal: string = 'p', digest: string = 'd1'): Approval
    {
        const F = ApprovalRepoFixture
        return new Approval(id, principal, 'act', 'POST', '/api/x', digest, '{"a":1}', F.At(submittedOffsetMs), F.At(expiresOffsetMs), ApprovalStatus.Pending, undefined, undefined, undefined, undefined)
    }

    public static async Approved(repository: IApprovalRepository, id: string, ticketOffsetMs: number): Promise<void>
    {
        const F = ApprovalRepoFixture
        await repository.Create(F.Pending(id, -F.Minute, F.Minute), F.Now)
        assert.equal(await repository.Resolve(id, ApprovalStatus.Approved, 'op', 'fine', F.At(ticketOffsetMs), F.Now), true)
    }

    public static Register(label: string, open: () => Promise<IApprovalRepository>): void
    {
        const F = ApprovalRepoFixture
        test(`${label}: FindPending returns the newest live pending match and ignores others`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('old', -3 * F.Minute, F.Minute), F.Now)
            await repository.Create(F.Pending('new', -F.Minute, F.Minute), F.Now)
            await repository.Create(F.Pending('expired', -2 * F.Minute, -F.Minute), F.Now)
            await repository.Create(F.Pending('other', 0, F.Minute, 'q'), F.Now)
            await repository.Create(F.Pending('diff', 0, F.Minute, 'p', 'd2'), F.Now)
            assert.equal((await repository.FindPending('p', 'd1', F.Now))?.Id, 'new')
            assert.equal(await repository.Resolve('new', ApprovalStatus.Refused, 'op', undefined, undefined, F.Now), true)
            assert.equal((await repository.FindPending('p', 'd1', F.Now))?.Id, 'old')
            assert.equal(await repository.FindPending('p', 'nope', F.Now), undefined)
        })

        test(`${label}: Get round-trips every field`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('a', -F.Minute, F.Minute), F.Now)
            assert.equal(await repository.Get('missing'), undefined)
            await repository.Resolve('a', ApprovalStatus.Approved, 'op', 'why', F.At(F.Minute), F.Now)
            const got = await repository.Get('a')
            assert.deepEqual(got, new Approval('a', 'p', 'act', 'POST', '/api/x', 'd1', '{"a":1}', F.At(-F.Minute), F.At(F.Minute), ApprovalStatus.Approved, 'op', F.Now, 'why', F.At(F.Minute)))
        })

        test(`${label}: Resolve succeeds once then false; false on an expired pending`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('a', -F.Minute, F.Minute), F.Now)
            await repository.Create(F.Pending('e', -2 * F.Minute, -F.Minute), F.Now)
            assert.equal(await repository.Resolve('a', ApprovalStatus.Approved, 'op', undefined, F.At(F.Minute), F.Now), true)
            assert.equal(await repository.Resolve('a', ApprovalStatus.Refused, 'op', undefined, undefined, F.Now), false)
            assert.equal(await repository.Resolve('e', ApprovalStatus.Approved, 'op', undefined, F.At(F.Minute), F.Now), false)
            assert.equal(await repository.Resolve('missing', ApprovalStatus.Approved, 'op', undefined, undefined, F.Now), false)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.Approved)
        })

        test(`${label}: Reserve claims once then Commit spends the ticket`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            assert.equal(await repository.Reserve('a', F.Now), true)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.InFlight)
            assert.equal(await repository.Reserve('a', F.Now), false)
            assert.equal(await repository.Commit('a'), true)
            assert.equal(await repository.Commit('a'), false)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.Used)
        })

        test(`${label}: Release returns an in-flight ticket to a usable Approved and allows a retry`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            assert.equal(await repository.Reserve('a', F.Now), true)
            assert.equal(await repository.Release('a'), true)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.Approved)
            // The same approval can be reserved again: a failed action keeps its ticket.
            assert.equal(await repository.Reserve('a', F.Now), true)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.InFlight)
        })

        test(`${label}: Commit and Release are false unless the ticket is in-flight`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            assert.equal(await repository.Commit('a'), false)
            assert.equal(await repository.Release('a'), false)
            assert.equal(await repository.Commit('missing'), false)
            assert.equal(await repository.Release('missing'), false)
            assert.equal((await repository.Get('a'))?.Stored, ApprovalStatus.Approved)
        })

        test(`${label}: Reserve is false past ticket expiry, for pending and for unknown ids`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            await repository.Create(F.Pending('p', 0, F.Minute), F.Now)
            assert.equal(await repository.Reserve('a', F.At(2 * F.Minute)), false)
            assert.equal(await repository.Reserve('p', F.Now), false)
            assert.equal(await repository.Reserve('missing', F.Now), false)
        })

        test(`${label}: two concurrent Reserve calls yield exactly one true`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            const [a, b] = await Promise.all([repository.Reserve('a', F.Now), repository.Reserve('a', F.Now)])
            assert.equal([a, b].filter(Boolean).length, 1)
        })

        test(`${label}: an in-flight ticket past its TicketExpiresAt derives Expired`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', F.Minute)
            assert.equal(await repository.Reserve('a', F.Now), true)
            assert.equal((await repository.Get('a'))?.StatusAt(F.At(2 * F.Minute)), ApprovalStatus.Expired)
        })

        test(`${label}: two concurrent Resolve calls yield exactly one true`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('a', -F.Minute, F.Minute), F.Now)
            const [a, b] = await Promise.all([
                repository.Resolve('a', ApprovalStatus.Approved, 'op1', undefined, F.At(F.Minute), F.Now),
                repository.Resolve('a', ApprovalStatus.Refused, 'op2', undefined, undefined, F.Now),
            ])
            assert.equal([a, b].filter(Boolean).length, 1)
        })

        test(`${label}: a pending approval is expired AT its ExpiresAt instant and cannot be resolved`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('a', -F.Minute, 0), F.Now)
            assert.equal((await repository.Get('a'))?.StatusAt(F.Now), ApprovalStatus.Expired)
            assert.equal(await repository.FindPending('p', 'd1', F.Now), undefined)
            assert.equal(await repository.Resolve('a', ApprovalStatus.Approved, 'op', undefined, F.At(F.Minute), F.Now), false)
        })

        test(`${label}: an approved ticket is expired AT its TicketExpiresAt instant and cannot be reserved`, async () =>
        {
            const repository = await open()
            await F.Approved(repository, 'a', 0)
            assert.equal((await repository.Get('a'))?.StatusAt(F.Now), ApprovalStatus.Expired)
            assert.equal(await repository.Reserve('a', F.Now), false)
        })

        test(`${label}: a second Create with the same id is rejected`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('a', -F.Minute, F.Minute), F.Now)
            await assert.rejects(repository.Create(F.Pending('a', 0, F.Minute), F.Now))
        })

        test(`${label}: List filters on the derived status, newest first, limited`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('pend', -F.Minute, F.Minute), F.Now)
            await repository.Create(F.Pending('exp', -3 * F.Minute, -F.Minute), F.Now)
            await repository.Create(F.Pending('appr', -2 * F.Minute, F.Minute), F.Now)
            await repository.Resolve('appr', ApprovalStatus.Approved, 'op', undefined, F.At(F.Minute), F.Now)
            const ids = async (status: ApprovalStatus | undefined, limit: number = 10): Promise<string[]> =>
                (await repository.List(status, F.Now, limit)).map(a => a.Id)
            assert.deepEqual(await ids(undefined), ['pend', 'appr', 'exp'])
            assert.deepEqual(await ids(undefined, 2), ['pend', 'appr'])
            assert.deepEqual(await ids(ApprovalStatus.Pending), ['pend'])
            assert.deepEqual(await ids(ApprovalStatus.Approved), ['appr'])
            assert.deepEqual(await ids(ApprovalStatus.Expired), ['exp'])
            assert.deepEqual(await ids(ApprovalStatus.Refused), [])
        })

        test(`${label}: List with a principal returns only that principal's, with the status filter and limit`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('mine-1', -F.Minute, F.Minute, 'agent-a'), F.Now)
            await repository.Create(F.Pending('mine-2', -2 * F.Minute, F.Minute, 'agent-a', 'd2'), F.Now)
            await repository.Create(F.Pending('mine-exp', -3 * F.Minute, -F.Minute, 'agent-a', 'd3'), F.Now)
            await repository.Create(F.Pending('theirs', 0, F.Minute, 'agent-b'), F.Now)
            await repository.Create(F.Pending('human', 0, F.Minute, 'operator@x'), F.Now)
            const ids = async (principal: string, status: ApprovalStatus | undefined, limit: number = 10): Promise<string[]> =>
                (await repository.List(status, F.Now, limit, principal)).map(a => a.Id)
            assert.deepEqual(await ids('agent-a', undefined), ['mine-1', 'mine-2', 'mine-exp'])
            assert.deepEqual(await ids('agent-a', ApprovalStatus.Pending), ['mine-1', 'mine-2'])
            assert.deepEqual(await ids('agent-a', ApprovalStatus.Pending, 1), ['mine-1'])
            assert.deepEqual(await ids('agent-b', undefined), ['theirs'])
            assert.deepEqual(await ids('nobody', undefined), [])
            assert.equal((await repository.List(undefined, F.Now, 10)).length, 5)
        })

        test(`${label}: Create prunes rows older than 90 days and keeps newer ones`, async () =>
        {
            const repository = await open()
            await repository.Create(F.Pending('old', -91 * F.Day, -90 * F.Day), F.Now)
            await repository.Create(F.Pending('young', -89 * F.Day, -88 * F.Day), F.Now)
            await repository.Create(F.Pending('fresh', 0, F.Minute), F.Now)
            assert.equal(await repository.Get('old'), undefined)
            assert.notEqual(await repository.Get('young'), undefined)
            assert.notEqual(await repository.Get('fresh'), undefined)
        })
    }
}

ApprovalRepoFixture.Register('InMemoryApprovalRepository', () => Promise.resolve(new InMemoryApprovalRepository()))

SqlTestSessions.Describe('SqlApprovalRepository', (makeSession, backend) =>
{
    ApprovalRepoFixture.Register(backend, async () => await SqlApprovalRepository.Open(await makeSession()))
})
