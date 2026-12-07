import { ReturnPath } from './return-path.js'

/**
 * A console page opened for one approval: `?approval=<id>` (pragmatic-app-host's AutomationLinks). The id must have
 * the approval id shape (`^[A-Za-z0-9_-]{1,128}$`, one value); anything else is no deep link. It carries no authority:
 * the portal only opens that approval, and approving needs the signed-in resolver. Frozen.
 */
export class DeepLink
{
    /** The page query parameter (AutomationLinks.QueryParam on the host). */
    public static readonly ApprovalParam = 'approval'

    private static readonly IdShape = /^[A-Za-z0-9_-]{1,128}$/
    private static readonly QueryStart = '?'
    private static readonly Assign = '='

    private constructor(public readonly ApprovalId: string)
    {
        Object.freeze(this)
    }

    /** The deep link in the page query `search` (`window.location.search`), or undefined. */
    public static Of(search: string): DeepLink | undefined
    {
        const values = new URLSearchParams(search).getAll(DeepLink.ApprovalParam)
        if (values.length !== 1 || !DeepLink.IdShape.test(values[0]))
        {
            return undefined
        }
        return new DeepLink(values[0])
    }

    /** Where a sign-in should return to keep this deep link: the page path (`window.location.pathname`) with only the
     *  approval query; undefined when the host would refuse it (ReturnPath.IsPlain). */
    public ReturnPath(pagePath: string): string | undefined
    {
        const path = pagePath + DeepLink.QueryStart + DeepLink.ApprovalParam + DeepLink.Assign + this.ApprovalId
        return ReturnPath.IsPlain(path) ? path : undefined
    }
}
