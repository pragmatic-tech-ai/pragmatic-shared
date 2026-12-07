import { ServiceBase, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { AppSessionClient } from '../api/app-session-client.js'
import { BrowserPage } from '../browser/browser-page.js'
import { AppShellConfig } from '../config/app-shell-config.js'
import { SignInPageViewModel } from './sign-in-page-view-model.js'

/**
 * Hosts the sign-in page for an application's sign-in .mu (the small application booted when there is no session):
 * its root binds `DataContext = $service(<the derived host>).Page`, and AppShellResources renders the page. An
 * application derives one with its configuration, e.g. `constructor(p) { super(p, PlatformShell.Config) }`, and
 * registers it with its own ServiceKey.
 */
export abstract class SignInHostService extends ServiceBase
{
    private readonly page: SignInPageViewModel

    protected constructor(provider: IServiceProvider, config: AppShellConfig)
    {
        super(provider)
        this.page = new SignInPageViewModel(config, new AppSessionClient(config), new BrowserPage(), SignInHostService.PageReturnTo())
    }

    /** The current page's deep-link return path (so Sign in keeps `?approval=<id>`), when there is a page and a link. */
    private static PageReturnTo(): string | undefined
    {
        if (typeof window === 'undefined')
        {
            return undefined
        }
        return AppShellConfig.DeepLinkOf(window.location.search)?.ReturnPath(window.location.pathname)
    }

    public get Page(): SignInPageViewModel
    {
        return this.page
    }
}
