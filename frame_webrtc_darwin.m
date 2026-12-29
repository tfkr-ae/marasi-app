//go:build !server

// Wails has no option for a script of the app's own that runs at document
// start in every frame, and adding one to a window's web view after Wails made
// it races the page's load. So every WKWebView gets the script as it is
// created, before it can load anything.

#import <WebKit/WebKit.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import <stdbool.h>

static NSString *frameScriptSource;
static id (*initWebView)(id, SEL, CGRect, WKWebViewConfiguration *);

#if TARGET_OS_OSX
void marasiKeepFrameLinksIn(void);
void marasiPrepareFrameLinks(WKWebViewConfiguration *configuration);
bool marasiStaysOnPage(void);

// Why an interface can't be kept offline here, or NULL once a web view is.
static const char *blocked = "The web view can't be kept offline";

static id preconnectFeature(void) {
    SEL list = NSSelectorFromString(@"_features");
    if (![WKPreferences respondsToSelector:list]) return nil;
    for (id feature in ((id (*)(id, SEL))objc_msgSend)([WKPreferences class], list)) {
        if ([[feature valueForKey:@"key"] isEqual:@"LinkPreconnect"]) return feature;
    }
    return nil;
}

// A page's Content Security Policy doesn't cover <link rel="preconnect"> or
// dns-prefetch, so a frame with no network could still open a connection to a
// host whose name carries data. WebKit has a switch for it, but no public one,
// and none that the app can find before macOS 13.3. iOS needs another way: the
// App Store takes no private API.
static void turnOffPreconnect(WKPreferences *preferences) {
    SEL lookups = NSSelectorFromString(@"_setDNSPrefetchingEnabled:");
    if ([preferences respondsToSelector:lookups]) {
        ((void (*)(id, SEL, BOOL))objc_msgSend)(preferences, lookups, NO);
    }
    id feature = preconnectFeature();
    SEL set = NSSelectorFromString(@"_setEnabled:forFeature:");
    if (feature != nil && [preferences respondsToSelector:set]) {
        ((void (*)(id, SEL, BOOL, id))objc_msgSend)(preferences, set, NO, feature);
    }
}

// Whether both are off, as the web view's own preferences say.
static BOOL preconnectIsOff(WKPreferences *preferences) {
    SEL lookups = NSSelectorFromString(@"_dnsPrefetchingEnabled");
    // Newer WebKit looks no name up for a link, and may drop the switch.
    if ([preferences respondsToSelector:lookups] && ((BOOL (*)(id, SEL))objc_msgSend)(preferences, lookups)) return NO;
    id feature = preconnectFeature();
    SEL get = NSSelectorFromString(@"_isEnabledForFeature:");
    return feature != nil && [preferences respondsToSelector:get] &&
        !((BOOL (*)(id, SEL, id))objc_msgSend)(preferences, get, feature);
}

// Sees that `webView`, just made, is as the frames in it need.
static void checkWebView(WKWebView *webView) {
    // A force click on a link would load its page.
    webView.allowsLinkPreview = NO;
    if (preconnectIsOff(webView.configuration.preferences) && !webView.allowsLinkPreview) blocked = NULL;
    else if (@available(macOS 13.3, *)) blocked = "The web view can't be kept offline";
    else blocked = "Needs macOS 13.3 or later";
}

const char *marasiInterfacesBlocked(void) {
    if (blocked != NULL) return blocked;
    return marasiStaysOnPage() ? NULL : "The web view can't be kept offline";
}
#endif

static id initWebViewWithFrameScript(id self, SEL _cmd, CGRect frame, WKWebViewConfiguration *configuration) {
    // Made here, not in marasiAddFrameScript: WebKit starts up with its first
    // object, which has to happen on the main thread, and on iOS Go's main
    // runs on another.
    static WKUserScript *script;
    if (script == nil) {
        script = [[WKUserScript alloc] initWithSource:frameScriptSource
                                        injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                     forMainFrameOnly:NO];
    }
    [configuration.userContentController addUserScript:script];
#if TARGET_OS_OSX
    turnOffPreconnect(configuration.preferences);
    marasiPrepareFrameLinks(configuration);
    id webView = initWebView(self, _cmd, frame, configuration);
    checkWebView(webView);
    return webView;
#else
    return initWebView(self, _cmd, frame, configuration);
#endif
}

void marasiAddFrameScript(const char *source) {
    frameScriptSource = [[NSString alloc] initWithUTF8String:source];
    Method method = class_getInstanceMethod([WKWebView class], @selector(initWithFrame:configuration:));
    initWebView = (id (*)(id, SEL, CGRect, WKWebViewConfiguration *))method_setImplementation(
        method, (IMP)initWebViewWithFrameScript);
#if TARGET_OS_OSX
    marasiKeepFrameLinksIn();
#endif
}
