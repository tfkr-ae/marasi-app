//go:build !server

// Wails has no option for a script of the app's own that runs at document
// start in every frame, and adding one to a window's web view after Wails made
// it races the page's load. So every WKWebView gets the script as it is
// created, before it can load anything.

#import <WebKit/WebKit.h>
#import <objc/message.h>
#import <objc/runtime.h>

static NSString *frameScriptSource;
static id (*initWebView)(id, SEL, CGRect, WKWebViewConfiguration *);

#if TARGET_OS_OSX
// A page's Content Security Policy doesn't cover <link rel="preconnect"> or
// dns-prefetch, so a
// frame with no network could still open a connection to a host whose name
// carries data. WebKit has a switch for it, but no public one. iOS needs
// another way: the App Store takes no private API.
static void turnOffPreconnect(WKPreferences *preferences) {
    SEL lookups = NSSelectorFromString(@"_setDNSPrefetchingEnabled:");
    if ([preferences respondsToSelector:lookups]) {
        ((void (*)(id, SEL, BOOL))objc_msgSend)(preferences, lookups, NO);
    }
    SEL list = NSSelectorFromString(@"_features");
    SEL set = NSSelectorFromString(@"_setEnabled:forFeature:");
    if ([WKPreferences respondsToSelector:list] && [preferences respondsToSelector:set]) {
        NSArray *features = ((id (*)(id, SEL))objc_msgSend)([WKPreferences class], list);
        for (id feature in features) {
            if (![[feature valueForKey:@"key"] isEqual:@"LinkPreconnect"]) continue;
            ((void (*)(id, SEL, BOOL, id))objc_msgSend)(preferences, set, NO, feature);
            return;
        }
    }
    NSLog(@"Marasi: this WebKit has no switch for preconnect, so an extension interface can open connections");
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
#endif
    return initWebView(self, _cmd, frame, configuration);
}

void marasiAddFrameScript(const char *source) {
    frameScriptSource = [[NSString alloc] initWithUTF8String:source];
    Method method = class_getInstanceMethod([WKWebView class], @selector(initWithFrame:configuration:));
    initWebView = (id (*)(id, SEL, CGRect, WKWebViewConfiguration *))method_setImplementation(
        method, (IMP)initWebViewWithFrameScript);
}
