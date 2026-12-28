//go:build !server

// Wails has no option for a script of the app's own that runs at document
// start in every frame, and adding one to a window's web view after Wails made
// it races the page's load. So every WKWebView gets the script as it is
// created, before it can load anything.

#import <WebKit/WebKit.h>
#import <objc/runtime.h>

static NSString *frameScriptSource;
static id (*initWebView)(id, SEL, CGRect, WKWebViewConfiguration *);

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
    return initWebView(self, _cmd, frame, configuration);
}

void marasiAddFrameScript(const char *source) {
    frameScriptSource = [[NSString alloc] initWithUTF8String:source];
    Method method = class_getInstanceMethod([WKWebView class], @selector(initWithFrame:configuration:));
    initWebView = (id (*)(id, SEL, CGRect, WKWebViewConfiguration *))method_setImplementation(
        method, (IMP)initWebViewWithFrameScript);
}
