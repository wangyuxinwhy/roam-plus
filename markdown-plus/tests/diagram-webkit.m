// Optional macOS CSS regression. Feed only the synthetic diagram fixture from diagram.mjs.
// This view has no connection to the running Pi, browser profiles or system pointer.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSWindow *window;
static WKWebView *view;
static const struct { int x, y; BOOL visible; } points[] = {
    {760, 80, NO}, {222, 180, YES}, {121, 120, YES}, {46, 317, YES},
    {760, 80, NO}, {418, 300, YES}, {535, 42, YES}, {760, 80, NO}
};

static void probe(size_t index) {
    if (index == sizeof(points) / sizeof(points[0])) {
        puts("PASS: WebKit diagram hover, move to trigger, leave and re-enter");
        exit(0);
    }
    const int x = points[index].x, y = points[index].y;
    // WebKit ignores plain mouseMoved in an inactive offscreen window. A local
    // drag move updates its real :hover chain without a click or OS input.
    NSEvent *move = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDragged
        location:NSMakePoint(x, 800 - y) modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:window.windowNumber context:nil eventNumber:index clickCount:0 pressure:0];
    [view mouseDragged:move];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 140 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        NSString *read = @"(()=>{const s=document.querySelector('figure svg'), b=document.querySelector('[data-diagram-menu]');"
            "const style=getComputedStyle(b);return [s.matches(':hover') || b.matches(':hover'),"
            "style.opacity==='1',style.pointerEvents!=='none',b.matches(':hover')]})()";
        [view evaluateJavaScript:read completionHandler:^(NSArray *state, NSError *error) {
            BOOL expected = points[index].visible;
            if (error || state.count != 4 || [state[0] boolValue] != expected ||
                [state[1] boolValue] != expected || [state[2] boolValue] != expected ||
                (x == 535 && ![state[3] boolValue])) {
                NSLog(@"WebKit at (%d, %d): expected %d, got [hover, visible, clickable, on button] %@ %@",
                      x, y, expected, state, error);
                exit(1);
            }
            probe(index + 1);
        }];
    });
}

int main(void) {
    @autoreleasepool {
        NSString *html = [[NSString alloc] initWithData:NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
                                              encoding:NSUTF8StringEncoding];
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        window = [[NSWindow alloc] initWithContentRect:NSMakeRect(-8200, -8200, 800, 800)
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 800, 800) configuration:config];
        window.contentView = view;
        window.ignoresMouseEvents = YES;
        [window orderBack:nil];
        [view loadHTMLString:html baseURL:nil];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{ probe(0); });
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 12 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ exit(2); });
        [NSApp run];
    }
    return 0;
}
