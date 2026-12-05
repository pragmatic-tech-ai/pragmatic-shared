import { AutomationPolicy } from './automation-policy.js'

/** Where the single runtime automation policy is kept. Load returns the default policy when nothing is stored. */
export interface IAutomationPolicyRepository
{
    Load(): Promise<AutomationPolicy>
    Save(policy: AutomationPolicy): Promise<void>
}

/** Process-local policy store, for tests and single-process hosts. */
export class InMemoryAutomationPolicyRepository implements IAutomationPolicyRepository
{
    private stored: AutomationPolicy | undefined

    public Load(): Promise<AutomationPolicy>
    {
        return Promise.resolve(this.stored ?? AutomationPolicy.Default())
    }

    public Save(policy: AutomationPolicy): Promise<void>
    {
        this.stored = policy
        return Promise.resolve()
    }
}
