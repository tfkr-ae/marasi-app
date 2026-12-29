//go:build !ios && !server

// What the browser itself does with a link, on macOS. The app asks before a
// link of an extension's interface opens, but only its click reaches the page:
// a force click's preview, "Download Linked File" in the menu, and a drop would
// each send the address, and what it carries, with no question asked. No frame
// is asked about any of this, so it is done to every WKWebView.

#import <WebKit/WebKit.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import <stdbool.h>

// Swaps `name`'s implementation on `class`, or adds one over an inherited one.
// Returns the one it had.
static IMP takeOver(Class class, SEL name, id block) {
    Method method = class_getInstanceMethod(class, name);
    IMP real = method_getImplementation(method);
    IMP ours = imp_implementationWithBlock(block);
    if (!class_addMethod(class, name, ours, method_getTypeEncoding(method))) {
        method_setImplementation(method, ours);
    }
    return real;
}

// Whether the right click under way is on the app's own page. Only its document
// can say so (marasiPrepareFrameLinks), and each press of the mouse forgets it.
static BOOL onAppPage;

@interface MarasiMenuWatch : NSObject <WKScriptMessageHandler>
@end
@implementation MarasiMenuWatch
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    onAppPage = message.frameInfo.isMainFrame;
}
@end

// Whether an interface is on screen. Without one, menus and previews are as
// WebKit has them. Used on the main thread only.
static BOOL linksKept;
static NSHashTable<WKWebView *> *webViews;

void marasiKeepLinksOfInterfaces(bool kept) {
    dispatch_async(dispatch_get_main_queue(), ^{
        linksKept = kept;
        for (WKWebView *webView in webViews) webView.allowsLinkPreview = !kept;
    });
}

// Follows `webView`, just made. Returns whether its previews can be turned off.
bool marasiWatchLinkPreview(WKWebView *webView) {
    if (webViews == nil) webViews = [NSHashTable weakObjectsHashTable];
    [webViews addObject:webView];
    webView.allowsLinkPreview = NO;
    BOOL off = !webView.allowsLinkPreview;
    webView.allowsLinkPreview = !linksKept;
    return off;
}

static NSString *const NAMED = @"WKMenuItemIdentifier";

// The items a frame's menu keeps, by WebKit's name for them: none of them takes
// an address anywhere but the clipboard. WebKit names neither Cut nor the menus
// for a text's case, font and direction.
static BOOL staysInFrames(NSMenuItem *item) {
    static NSSet *kept;
    if (kept == nil) {
        kept = [[NSSet alloc] initWithArray:@[
            @"Copy", @"CopyLink", @"CopyImage", @"CopyMediaLink", @"CopySubject", @"Paste", @"LookUp", @"Translate",
            @"SpellingMenu", @"SubstitutionsMenu", @"SpeechMenu", @"WritingTools", @"PlayAnimation", @"PauseAnimation",
            @"PlayAllAnimations", @"PauseAllAnimations", @"ShowHideMediaControls", @"ToggleFullScreen", @"InspectElement",
        ]];
    }
    return ![item.identifier hasPrefix:NAMED] || [kept containsObject:[item.identifier substringFromIndex:NAMED.length]];
}

static void keepFrameItems(NSMenu *menu) {
    BOOL named = NO;
    for (NSMenuItem *item in menu.itemArray) named = named || [item.identifier hasPrefix:NAMED];
    // A menu of a WebKit that names nothing can't be told apart: it goes whole.
    // No separator stays at either end, or beside another.
    BOOL below = NO;
    for (NSInteger i = menu.numberOfItems - 1; i >= 0; i--) {
        NSMenuItem *item = [menu itemAtIndex:i];
        if (item.isSeparatorItem ? below : named && staysInFrames(item)) below = !item.isSeparatorItem;
        else [menu removeItemAtIndex:i];
    }
    if (menu.numberOfItems > 0 && [menu itemAtIndex:0].isSeparatorItem) [menu removeItemAtIndex:0];
}

static BOOL staysOnPage;

// Whether the app's page may go to `url`. A link dropped on it, or on a frame
// that accepts drops, would take the whole window there.
static BOOL isAppPage(NSURL *url) {
    return [url.scheme isEqualToString:@"wails"] || [url.absoluteString isEqualToString:@"about:blank"] ||
        [url.absoluteString hasPrefix:@"blob:wails:"];
}

static void decideNavigation(id self, SEL _cmd, WKWebView *webView, WKNavigationAction *action, void (^decide)(WKNavigationActionPolicy)) {
    BOOL leaves = action.targetFrame.isMainFrame && !isAppPage(action.request.URL);
    decide(leaves ? WKNavigationActionPolicyCancel : WKNavigationActionPolicyAllow);
}

// Whether Wails' delegate took that check. It has none of its own.
bool marasiStaysOnPage(void) { return staysOnPage; }

// Once, before any web view is made.
void marasiKeepFrameLinksIn(void) {
    Class class = [WKWebView class];

    SEL press = @selector(mouseDown:), rightPress = @selector(rightMouseDown:);
    __block void (*realPress)(id, SEL, NSEvent *) = (void *)takeOver(class, press, ^(id view, NSEvent *event) {
        onAppPage = NO;
        realPress(view, press, event);
    });
    __block void (*realRightPress)(id, SEL, NSEvent *) = (void *)takeOver(class, rightPress, ^(id view, NSEvent *event) {
        onAppPage = NO;
        realRightPress(view, rightPress, event);
    });
    SEL opens = @selector(willOpenMenu:withEvent:);
    __block void (*realOpens)(id, SEL, NSMenu *, NSEvent *) = (void *)takeOver(class, opens, ^(id view, NSMenu *menu, NSEvent *event) {
        realOpens(view, opens, menu, event);
        if (linksKept && !onAppPage) keepFrameItems(menu);
        onAppPage = NO;
    });
    SEL delegated = @selector(setNavigationDelegate:);
    __block void (*realDelegated)(id, SEL, id) = (void *)takeOver(class, delegated, ^(id view, id delegate) {
        // WebKit asks which methods the delegate has as it is set.
        SEL decides = @selector(webView:decidePolicyForNavigationAction:decisionHandler:);
        if (delegate != nil && class_getMethodImplementation([delegate class], decides) != (IMP)decideNavigation) {
            staysOnPage = class_addMethod([delegate class], decides, (IMP)decideNavigation, "v@:@@@?");
        }
        realDelegated(view, delegated, delegate);
    });
}

// Prepares a web view's configuration, before the web view is made.
void marasiPrepareFrameLinks(WKWebViewConfiguration *configuration) {
    // In a world of its own, so the page's scripts can't change what it uses.
    WKContentWorld *world = [WKContentWorld worldWithName:@"marasi"];
    WKUserContentController *scripts = configuration.userContentController;
    [scripts removeScriptMessageHandlerForName:@"marasiMenu" contentWorld:world];
    [scripts addScriptMessageHandler:[MarasiMenuWatch new] contentWorld:world name:@"marasiMenu"];
    [scripts addUserScript:[[WKUserScript alloc]
                                 initWithSource:@"addEventListener('contextmenu', () => webkit.messageHandlers.marasiMenu.postMessage(null), true)"
                                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                               forMainFrameOnly:YES
                                 inContentWorld:world]];
}
