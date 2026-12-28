//go:build ios

// The App Store takes no private API, so iOS can't turn connections ahead of
// time off as macOS does (frame_webrtc_darwin.m). What public API has is a
// proxy for the whole web view. One that nothing answers at stops every
// connection and name lookup but those to the hosts it leaves out: WebKit
// leaves the name to the proxy.

#import <Network/Network.h>
#import <WebKit/WebKit.h>

// Closes the web view to all but `hosts`, one a line, or opens it. Returns why
// it couldn't, or NULL.
const char *marasiLimitWebViewNetwork(bool closed, const char *hosts) {
    if (@available(iOS 17.0, *)) {
        NSArray<nw_proxy_config_t> *proxies = @[];
        if (closed) {
            nw_endpoint_t nobody = nw_endpoint_create_host("127.0.0.1", "1");
            nw_proxy_config_t proxy = nw_proxy_config_create_http_connect(nobody, NULL);
            nw_proxy_config_set_failover_allowed(proxy, false);
            for (NSString *host in [@(hosts) componentsSeparatedByString:@"\n"]) {
                // It leaves out the host's subdomains too, and has no way not to.
                if (host.length > 0) nw_proxy_config_add_excluded_domain(proxy, host.UTF8String);
            }
            proxies = @[ proxy ];
        }
        dispatch_semaphore_t held = dispatch_semaphore_create(0);
        dispatch_async(dispatch_get_main_queue(), ^{
            WKWebsiteDataStore *store = WKWebsiteDataStore.defaultDataStore;
            store.proxyConfigurations = proxies;
            // WebKit's network process gets the proxy as a message of its own.
            // This answer comes from there, and so after it.
            [store.httpCookieStore getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
                dispatch_semaphore_signal(held);
            }];
        });
        return dispatch_semaphore_wait(held, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC)) == 0
            ? NULL
            : "The web view didn't answer";
    }
    return closed ? "Needs iOS 17 or later" : NULL;
}
