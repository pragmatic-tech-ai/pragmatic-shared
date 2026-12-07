import type { AppSession } from '../api/app-session.js'
import type { AppSessionClient } from '../api/app-session-client.js'
import type { IPageNavigator } from '../browser/browser-page.js'
import { AppShellConfig } from '../config/app-shell-config.js'
import type { DeepLink } from '../config/deep-link.js'

/** What the boot did. */
export enum BootOutcome
{
    /** A session: the shell is mounted. */
    Shell = 'shell',
    /** No session, and the application signs in by OIDC only: the browser left for the identity provider. */
    Redirected = 'redirected',
    /** No session: the sign-in page is mounted. */
    SignInPage = 'sign-in-page',
    /** The session probe failed (host down, network): the sign-in page says so. */
    Unreachable = 'unreachable',
    /** No session, back from a sign-in that did not complete (`?sign_in=failed`): the sign-in page says so, and an
     *  OIDC-only application does not send the browser straight back to the identity provider. */
    SignInFailed = 'sign-in-failed',
    /** At the signed-out page (AppShellPaths.SignedOut, where the IdP returns a browser after logout): the sign-in page
     *  is mounted without probing the session, and an OIDC-only application does not send the browser to the IdP. */
    SignedOut = 'signed-out',
}

/**
 * The application's two compiled applications and how to wire them. TApp is the Mural Application in a browser
 * (BrowserShellMount mounts one); anything in tests. Each is loaded only when needed (a dynamic import of the
 * compiled .mu), so the sign-in page never loads the shell.
 */
export interface IShellApplications<TApp>
{
    LoadSignIn(): Promise<TApp>
    LoadShell(): Promise<TApp>
    /** Shows why the shell could not start on the sign-in page (its SignInPageViewModel.ShowError). */
    ShowSignInError(app: TApp, message: string): void
    /** Shows that the last sign-in did not complete (its SignInPageViewModel.ShowSignInFailed, whose Try again signs
     *  in again); absent: ShowSignInError. */
    ShowSignInFailed?(app: TApp, message: string): void
    /** Binds the session service (AppSessionService.Initialize) and anything else the shell needs before it mounts.
     *  `deepLink` is the page's approval deep link (`?approval=<id>`, validated), for the portal to open that approval. */
    StartShell(app: TApp, session: AppSession, client: AppSessionClient, deepLink?: DeepLink): Promise<void> | void
    Mount(app: TApp): void
}

/**
 * Boots an application in a plain browser tab. Probes the session cookie, then loads exactly one application: the
 * shell when there is a session, else either the identity provider (an OIDC-only application) or the sign-in page.
 * A probe that fails for another reason shows the sign-in page saying the application cannot be reached. At the
 * signed-out page (Paths.SignedOut) it shows the sign-in page straight away: sending the browser back to the IdP there
 * would sign the person in again. Signing in, signing out and expiry all reload (or leave) the page, so each boot starts
 * from a clean slate.
 */
export class AppShellBoot<TApp>
{
    private static readonly UnreachablePrefix = "Can't reach "
    private static readonly UnreachableSeparator = ': '
    private static readonly FailedPrefix = 'Signing in to '
    private static readonly FailedSuffix = " didn't complete."
    private static readonly RootPath = '/'

    /** The page's approval deep link (`?approval=<id>` of the approval id shape), or undefined. */
    public readonly DeepLink: DeepLink | undefined

    /** `search` is the page's query (`window.location.search`): the host's failure marker lands there. `path` is the
     *  page's path (`window.location.pathname`), compared with Paths.SignedOut. */
    public constructor(private readonly client: AppSessionClient, private readonly apps: IShellApplications<TApp>, private readonly navigator: IPageNavigator, private readonly search: string = '', private readonly path: string = '')
    {
        this.DeepLink = AppShellConfig.DeepLinkOf(search)
    }

    public async Run(): Promise<BootOutcome>
    {
        if (this.client.Config.IsSignedOutPage(this.path))
        {
            if (AppShellConfig.IsSignInFailure(this.search))
            {
                return await this.ShowSignInFailed()
            }
            this.apps.Mount(await this.apps.LoadSignIn())
            return BootOutcome.SignedOut
        }
        let session: AppSession | null
        try
        {
            session = await this.client.Session()
        }
        catch (e)
        {
            const app = await this.apps.LoadSignIn()
            this.apps.ShowSignInError(app, this.UnreachableText(e))
            this.apps.Mount(app)
            return BootOutcome.Unreachable
        }
        if (session === null)
        {
            if (AppShellConfig.IsSignInFailure(this.search))
            {
                return await this.ShowSignInFailed()
            }
            if (this.client.Config.RedirectsWhenSignedOut)
            {
                this.client.BeginOidcSignIn(this.navigator, this.ReturnTo())
                return BootOutcome.Redirected
            }
            this.apps.Mount(await this.apps.LoadSignIn())
            return BootOutcome.SignInPage
        }
        const shell = await this.apps.LoadShell()
        const started = this.apps.StartShell(shell, session, this.client, this.DeepLink)
        this.apps.Mount(shell)
        await started
        return BootOutcome.Shell
    }

    /** Where the sign-in returns to keep the deep link: the page path (the base path's root when none was given) with
     *  only the approval query; undefined without a deep link or when the host would refuse it. */
    private ReturnTo(): string | undefined
    {
        const page = this.path.length > 0 ? this.path : this.client.Config.ApiBasePath + AppShellBoot.RootPath
        return this.DeepLink?.ReturnPath(page)
    }

    private async ShowSignInFailed(): Promise<BootOutcome>
    {
        const app = await this.apps.LoadSignIn()
        const text = AppShellBoot.FailedPrefix + this.client.Config.ProductName + AppShellBoot.FailedSuffix
        if (this.apps.ShowSignInFailed !== undefined)
        {
            this.apps.ShowSignInFailed(app, text)
        }
        else
        {
            this.apps.ShowSignInError(app, text)
        }
        this.apps.Mount(app)
        return BootOutcome.SignInFailed
    }

    private UnreachableText(failure: unknown): string
    {
        const message = failure instanceof Error ? failure.message : String(failure)
        return AppShellBoot.UnreachablePrefix + this.client.Config.ProductName + AppShellBoot.UnreachableSeparator + message
    }
}
