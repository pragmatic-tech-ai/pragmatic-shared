import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { HostFixture } from '../../tests/support/host-fixture.js'
import { HttpMethod } from '../../http/http-method.js'
import { ProblemMapper } from '../../http/problem-mapper.js'
import { RouteAuth } from '../../routing/route.js'
import { AutomationCeiling } from '../../automation/automation-ceiling.js'
import { AutomationGate } from '../../automation/automation-gate.js'
import type { NotifyLimit } from '../../automation/automation-gate.js'
import { AutomationLinks } from '../../automation/automation-links.js'
import { InMemoryAutomationPolicyRepository } from '../../automation/automation-policy-repository.js'
import { InMemoryApprovalRepository } from '../../automation/approval-repository.js'
import type { ApprovalNotice, IApprovalNotifier } from '../../automation/approval-notifier.js'

/** Records every notice; Behaviour decides what Queued does with it. */
class RecordingNotifier implements IApprovalNotifier
{
    public readonly Notices: ApprovalNotice[] = []
    private signal: () => void = () => undefined
    private readonly called = new Promise<void>(resolve => { this.signal = resolve })

    public constructor(private readonly behaviour: 'resolve' | 'hang' | 'reject' | 'throw' = 'resolve')
    {
    }

    public Queued(notice: ApprovalNotice): Promise<void>
    {
        this.Notices.push(notice)
        this.signal()
        if (this.behaviour === 'throw')
        {
            throw new RangeError('smtp exploded')
        }
        if (this.behaviour === 'reject')
        {
            return Promise.reject(new TypeError('connect ECONNREFUSED'))
        }
        if (this.behaviour === 'hang')
        {
            return new Promise<void>(() => undefined)
        }
        return Promise.resolve()
    }

    /** Resolves once Queued was called (the call is fire-and-forget, after the response). */
    public async Called(): Promise<void>
    {
        await this.called
    }
}

class NotifyKit
{
    public static readonly Base = 'https://admin.example.com'
    public static readonly Console = 'platform'

    public readonly Fixture = new HostFixture()
    public readonly Problems: unknown[] = []
    public Gate: AutomationGate | undefined
    public Cookie = ''

    public async Start(notifier: IApprovalNotifier | undefined, limit: NotifyLimit | undefined = undefined): Promise<this>
    {
        this.Fixture.Routes.Add({ Method: HttpMethod.Post, Pattern: '/api/sup', Auth: RouteAuth.Session, Role: 'ops', ActionId: 'platform.sup.do', Ceiling: AutomationCeiling.Supervised, Handler: async ctx => ctx.WriteJson(200, { ran: true }) })
        this.Gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: NotifyKit.Console, Links: new AutomationLinks(NotifyKit.Base), Notifier: notifier, NotifyLimit: limit })
        await this.Fixture.Start({ AllowedHosts: ['console.example'] }, { Automation: this.Gate, Problems: new ProblemMapper(err => this.Problems.push(err)) })
        this.Cookie = await this.Fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
        return this
    }

    public Queue(json: unknown): ReturnType<HostFixture['Send']>
    {
        return this.Fixture.Send('/api/sup', { Method: 'POST', Cookie: this.Cookie, Json: json })
    }

    /** Lets every queued macrotask (the deferred notifier call and its catch) run. */
    public static async Settle(): Promise<void>
    {
        for (let i = 0; i < 5; i++)
        {
            await new Promise<void>(resolve => setImmediate(resolve))
        }
    }

    public static async Within<T>(ms: number, work: Promise<T>): Promise<T>
    {
        let timer: NodeJS.Timeout | undefined
        const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out after ' + ms + ' ms')), ms) })
        try
        {
            return await Promise.race([work, timeout])
        }
        finally
        {
            clearTimeout(timer)
        }
    }
}

describe('AppHost approval-queued notifier', () =>
{
    let kit: NotifyKit

    beforeEach(() =>
    {
        kit = new NotifyKit()
    })

    afterEach(async () => await NotifyKit.Within(2_000, kit.Fixture.Stop()))

    it('notifies a new approval exactly once, with every notice field; an identical re-send does not notify', async () =>
    {
        const notifier = new RecordingNotifier()
        await kit.Start(notifier)
        const first = await kit.Queue({ a: 1 })
        assert.equal(first.Status, 202)
        await NotifyKit.Within(1_000, notifier.Called())
        const id = (first.Json().approval as { id: string }).id
        const stored = await kit.Gate!.Approvals.Get(id)
        assert.equal(notifier.Notices.length, 1)
        assert.deepEqual({ ...notifier.Notices[0] }, {
            ApprovalId: id,
            ActionId: 'platform.sup.do',
            Principal: 'coordinator',
            SubmittedAt: stored!.SubmittedAt,
            ExpiresAt: stored!.ExpiresAt,
            Link: NotifyKit.Base + '/?approval=' + id,
            Console: NotifyKit.Console,
        })

        const again = await kit.Queue({ a: 1 })
        assert.equal(again.Status, 202)
        assert.equal((again.Json().approval as { id: string }).id, id)
        await NotifyKit.Settle()
        assert.equal(notifier.Notices.length, 1)

        const other = await kit.Queue({ a: 2 })
        assert.equal(other.Status, 202)
        await NotifyKit.Settle()
        assert.equal(notifier.Notices.length, 2)
        assert.deepEqual(kit.Problems, [])
    })

    it('answers the 202 at once while the notifier never settles (an SMTP server that hangs)', async () =>
    {
        const notifier = new RecordingNotifier('hang')
        await kit.Start(notifier)
        const answer = await NotifyKit.Within(1_000, kit.Queue({ a: 1 }))
        assert.equal(answer.Status, 202)
        await NotifyKit.Within(1_000, notifier.Called())
        assert.equal(notifier.Notices.length, 1)
        assert.equal((await kit.Fixture.AuditRepository.Recent(1))[0]?.Status, 202)
    })

    for (const behaviour of ['reject', 'throw'] as const)
    {
        it(`keeps the 202 when the notifier ${behaviour === 'reject' ? 'rejects' : 'throws'}, and logs one problem naming the error without the link`, async () =>
        {
            const notifier = new RecordingNotifier(behaviour)
            await kit.Start(notifier)
            const answer = await kit.Queue({ a: 1 })
            assert.equal(answer.Status, 202)
            const id = (answer.Json().approval as { id: string }).id
            await NotifyKit.Within(1_000, notifier.Called())
            await NotifyKit.Settle()
            assert.equal(kit.Problems.length, 1)
            const logged = String((kit.Problems[0] as Error).message)
            assert.ok(logged.includes(behaviour === 'reject' ? 'TypeError' : 'RangeError'), logged)
            assert.ok(logged.includes(id), logged)
            assert.ok(!logged.includes(NotifyKit.Base), logged)
            assert.ok(!logged.includes('?approval='), logged)
            // The service keeps answering.
            assert.equal((await kit.Queue({ a: 3 })).Status, 202)
        })
    }

    it('survives a problem log that throws too: the host keeps answering', async () =>
    {
        const notifier = new RecordingNotifier('reject')
        kit.Fixture.Routes.Add({ Method: HttpMethod.Post, Pattern: '/api/sup', Auth: RouteAuth.Session, Role: 'ops', ActionId: 'platform.sup.do', Ceiling: AutomationCeiling.Supervised, Handler: async ctx => ctx.WriteJson(200, { ran: true }) })
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), () => new Date(), { Console: NotifyKit.Console, Notifier: notifier })
        await kit.Fixture.Start({ AllowedHosts: ['console.example'] }, { Automation: gate, Problems: new ProblemMapper(() => { throw new Error('log sink down') }) })
        const cookie = await kit.Fixture.SignIn('agent:coordinator', ['ops'], { pragmatic_principal: 'service' })
        assert.equal((await kit.Fixture.Send('/api/sup', { Method: 'POST', Cookie: cookie, Json: { a: 1 } })).Status, 202)
        await NotifyKit.Within(1_000, notifier.Called())
        await NotifyKit.Settle()
        assert.equal((await kit.Fixture.Send('/api/sup', { Method: 'POST', Cookie: cookie, Json: { a: 2 } })).Status, 202)
    })

    it('runs at most MaxInFlight notifications at once: a further one is dropped and logged, the 202 unaffected', async () =>
    {
        const notifier = new RecordingNotifier('hang')
        await kit.Start(notifier, { MaxInFlight: 2, DeadlineMs: 60_000 })
        for (const n of [1, 2, 3])
        {
            assert.equal((await kit.Queue({ n })).Status, 202)
        }
        await NotifyKit.Settle()
        assert.equal(notifier.Notices.length, 2)
        assert.equal(kit.Problems.length, 1)
        assert.match(String((kit.Problems[0] as Error).message), /dropped: notifications already in flight: 2/)
    })

    it('gives up on a notification that has not settled by the deadline: logged as timed out, its slot freed', async () =>
    {
        const notifier = new RecordingNotifier('hang')
        await kit.Start(notifier, { MaxInFlight: 1, DeadlineMs: 100 })
        assert.equal((await kit.Queue({ n: 1 })).Status, 202)
        await NotifyKit.Within(1_000, notifier.Called())
        await new Promise<void>(resolve => setTimeout(resolve, 250))
        assert.equal(kit.Problems.length, 1)
        assert.match(String((kit.Problems[0] as Error).message), /timed out after 100 ms/)
        assert.equal((await kit.Queue({ n: 2 })).Status, 202)
        await NotifyKit.Settle()
        assert.equal(notifier.Notices.length, 2)
    })

    it('calls nothing and logs nothing without a notifier', async () =>
    {
        await kit.Start(undefined)
        const answer = await kit.Queue({ a: 1 })
        assert.equal(answer.Status, 202)
        await NotifyKit.Settle()
        assert.deepEqual(kit.Problems, [])
    })
})
