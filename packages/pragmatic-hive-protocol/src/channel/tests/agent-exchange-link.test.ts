import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeLink, AgentExchangeRefusal } from '../agent-exchange-link.js'

describe('AgentExchangeLink.StatusOf', () =>
{
    it('maps the console refusal codes to the HTTP statuses the in-hive console reads', () =>
    {
        // The console counts 401/409 as refused (stop retrying) and reads 409/429 on a verify as not-claimed / throttled.
        assert.equal(AgentExchangeLink.StatusOf(AgentExchangeRefusal.ConsoleDisabled), 409)
        assert.equal(AgentExchangeLink.StatusOf(AgentExchangeRefusal.DomainNotClaimed), 409)
        assert.equal(AgentExchangeLink.StatusOf(AgentExchangeRefusal.Throttled), 429)
    })

    it('has a status for every refusal code', () =>
    {
        for (const code of AgentExchangeLink.Codes)
        {
            assert.equal(typeof AgentExchangeLink.StatusOf(code), 'number', code)
        }
    })
})
