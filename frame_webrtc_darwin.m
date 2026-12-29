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
bool marasiWatchLinkPreview(WKWebView *webView);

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

// A page's Content Security Policy doesn't cover <link rel="preconnect">, so a
// frame with no network could still open a connection to a host whose name
// carries data. WebKit has a switch for it, but no public one, and none that
// the app can find before macOS 13.3. iOS needs another way: the App Store
// takes no private API.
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
    // Newer WebKit may drop the switch. The rules below are what counts there.
    if ([preferences respondsToSelector:lookups] && ((BOOL (*)(id, SEL))objc_msgSend)(preferences, lookups)) return NO;
    id feature = preconnectFeature();
    SEL get = NSSelectorFromString(@"_isEnabledForFeature:");
    return feature != nil && [preferences respondsToSelector:get] &&
        !((BOOL (*)(id, SEL, id))objc_msgSend)(preferences, get, feature);
}

// The policy doesn't cover <link rel="dns-prefetch"> either, and macOS 27 looks
// its name up whatever the preference above says. To WebKit it is a ping, which
// a content rule can stop. The app's frames send none: not Interactsh,
// CyberChef or a rendered page. A page can't undo a rule, as it can a <meta>
// that turns prefetching off.
static NSString *const frameRules =
    @"[{\"trigger\": {\"url-filter\": \".*\", \"load-context\": [\"child-frame\"], \"resource-type\": [\"ping\"]},"
     "\"action\": {\"type\": \"block\"}}]";
static WKContentRuleList *compiledFrameRules;
static dispatch_group_t compilingFrameRules;

// Gives a web view the rules: at once when they are ready, or as they are.
// Runs on the main thread, as WebKit's answer does.
static void addFrameRules(WKUserContentController *controller) {
    static NSMutableArray<WKUserContentController *> *waiting;
    if (compiledFrameRules != nil) {
        [controller addContentRuleList:compiledFrameRules];
        return;
    }
    if (waiting != nil) {
        [waiting addObject:controller];
        return;
    }
    waiting = [[NSMutableArray alloc] initWithObjects:controller, nil];
    dispatch_group_enter(compilingFrameRules);
    [[WKContentRuleListStore defaultStore]
        compileContentRuleListForIdentifier:@"marasi-frames"
                     encodedContentRuleList:frameRules
                          completionHandler:^(WKContentRuleList *rules, NSError *error) {
        if (rules != nil) {
            compiledFrameRules = (__bridge WKContentRuleList *)CFBridgingRetain(rules);
            for (WKUserContentController *one in waiting) [one addContentRuleList:rules];
        } else {
            NSLog(@"compiling the rules for frames: %@", error);
        }
        [waiting removeAllObjects];
        dispatch_group_leave(compilingFrameRules);
    }];
}

// Sees that `webView`, just made, is as the frames in it need.
static void checkWebView(WKWebView *webView) {
    // A force click on a link would load its page.
    BOOL previewsTurnOff = marasiWatchLinkPreview(webView);
    if (preconnectIsOff(webView.configuration.preferences) && previewsTurnOff) blocked = NULL;
    else if (@available(macOS 13.3, *)) blocked = "The web view can't be kept offline";
    else blocked = "Needs macOS 13.3 or later";
}

// Not for the main thread: it waits for the rules, which take a moment at start.
const char *marasiInterfacesBlocked(void) {
    if (blocked != NULL) return blocked;
    if (dispatch_group_wait(compilingFrameRules, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC)) != 0 || compiledFrameRules == nil) {
        return "The web view can't be kept offline";
    }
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
    addFrameRules(configuration.userContentController);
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
    compilingFrameRules = dispatch_group_create();
    marasiKeepFrameLinksIn();
#endif
}
