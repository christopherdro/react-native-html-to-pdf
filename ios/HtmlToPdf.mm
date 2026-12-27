#import "HtmlToPdf.h"
#import <React/RCTConvert.h>
#import <React/RCTEventDispatcher.h>
#import <UIKit/UIKit.h>

#define PDFSize CGSizeMake(612, 792)

@implementation UIPrintPageRenderer (PDF)
- (NSData *)printToPDF:(NSInteger *)_numberOfPages
       backgroundColor:(UIColor *)_bgColor {
  NSMutableData *pdfData = [NSMutableData data];
  UIGraphicsBeginPDFContextToData(pdfData, self.paperRect, nil);

  [self prepareForDrawingPages:NSMakeRange(0, self.numberOfPages)];

  CGRect bounds = UIGraphicsGetPDFContextBounds();

  for (int i = 0; i < self.numberOfPages; i++) {
    UIGraphicsBeginPDFPage();

    CGContextRef currentContext = UIGraphicsGetCurrentContext();
    CGContextSetFillColorWithColor(currentContext, _bgColor.CGColor);
    CGContextFillRect(currentContext, self.paperRect);

    [self drawPageAtIndex:i inRect:bounds];
  }

  *_numberOfPages = self.numberOfPages;

  UIGraphicsEndPDFContext();
  return pdfData;
}
@end

// Everything one convert() call needs, so overlapping calls can't overwrite each
// other's options or promise.
@interface HtmlToPdfJob : NSObject
@property(nonatomic, copy) RCTPromiseResolveBlock resolve;
@property(nonatomic, copy) RCTPromiseRejectBlock reject;
@property(nonatomic, copy) NSString *html;
@property(nonatomic, copy) NSString *filePath;
@property(nonatomic, strong) UIColor *bgColor;
@property(nonatomic, assign) CGSize pdfSize;
@property(nonatomic, assign) UIEdgeInsets padding;
@property(nonatomic, assign) BOOL base64;
@property(nonatomic, assign) BOOL shouldPrintBackgrounds;
@end

@implementation HtmlToPdfJob
@end

@implementation HtmlToPdf {
  RCTEventDispatcher *_eventDispatcher;
  WKWebView *_webView;
  // The web view renders one document at a time, so jobs run in call order. The
  // first job is the active one. Only touched on the main queue.
  NSMutableArray<HtmlToPdfJob *> *_jobs;
  BOOL autoHeight;
}

- (instancetype)init {
  if (self = [super init]) {
    _webView = [[WKWebView alloc] initWithFrame:self.bounds];
    _webView.navigationDelegate = self;
    [self addSubview:_webView];
    _jobs = [NSMutableArray new];
    autoHeight = false;
  }
  return self;
}
RCT_EXPORT_MODULE()

- (void)add:(double)a
          b:(double)b
    resolve:(RCTPromiseResolveBlock)resolve
     reject:(RCTPromiseRejectBlock)reject {
  NSNumber *result = [[NSNumber alloc] initWithInteger:a + b];
  resolve(result);
}

- (void)convert:(JS::NativeHtmlToPdf::PDFOptions &)options
        resolve:(RCTPromiseResolveBlock)resolve
         reject:(RCTPromiseRejectBlock)reject {

  if (!options.html()) {
    reject(RCTErrorUnspecified, @"Invalid html parameter.", nil);
    return;
  }

  HtmlToPdfJob *job = [HtmlToPdfJob new];
  job.resolve = resolve;
  job.reject = reject;
  job.html = options.html();

  NSString *fileName = options.fileName()
                           ?: [[NSProcessInfo processInfo] globallyUniqueString];

  // Default Color
  job.bgColor = [UIColor colorWithRed:(246.0 / 255.0)
                                green:(245.0 / 255.0)
                                 blue:(240.0 / 255.0)
                                alpha:1];
  if (options.bgColor()) {
    NSString *hex = options.bgColor();
    hex = [hex uppercaseString];
    NSString *cString = [hex
        stringByTrimmingCharactersInSet:[NSCharacterSet
                                            whitespaceAndNewlineCharacterSet]];

    if ((cString.length) == 7) {
      NSScanner *scanner = [NSScanner scannerWithString:cString];

      UInt32 rgbValue = 0;
      [scanner setScanLocation:1]; // Bypass '#' character
      [scanner scanHexInt:&rgbValue];

      job.bgColor =
          [UIColor colorWithRed:((float)((rgbValue & 0xFF0000) >> 16)) / 255.0
                          green:((float)((rgbValue & 0x00FF00) >> 8)) / 255.0
                           blue:((float)((rgbValue & 0x0000FF) >> 0)) / 255.0
                          alpha:1.0];
    }
  }

  if (options.directory() &&
      [options.directory() isEqualToString:@"Documents"]) {
    NSArray *paths = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory,
                                                         NSUserDomainMask, YES);
    NSString *documentsPath = [paths objectAtIndex:0];

    job.filePath =
        [NSString stringWithFormat:@"%@/%@.pdf", documentsPath, fileName];
  } else {
    job.filePath = [NSString
        stringWithFormat:@"%@%@.pdf", NSTemporaryDirectory(), fileName];
  }

  job.base64 = options.base64().value_or(false);
  job.shouldPrintBackgrounds = options.shouldPrintBackgrounds().value_or(false);

  // Width and height are independent, each with its own default.
  job.pdfSize = CGSizeMake(options.width().value_or(PDFSize.width),
                           options.height().value_or(PDFSize.height));

  if (options.padding()) {
    CGFloat padding = options.padding().value();
    job.padding = UIEdgeInsetsMake(padding, padding, padding, padding);
  } else {
    job.padding = UIEdgeInsetsMake(options.paddingTop().value_or(10),
                                   options.paddingLeft().value_or(10),
                                   options.paddingBottom().value_or(10),
                                   options.paddingRight().value_or(10));
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    [self->_jobs addObject:job];
    if (self->_jobs.count == 1) {
      [self startNextJob];
    }
  });
}

- (void)startNextJob {
  HtmlToPdfJob *job = _jobs.firstObject;
  if (!job) {
    return;
  }

  if (@available(iOS 16.4, *)) {
    _webView.configuration.preferences.shouldPrintBackgrounds =
        job.shouldPrintBackgrounds;
  }

  NSURL *baseURL = [NSURL fileURLWithPath:[[NSBundle mainBundle] bundlePath]];
  [_webView loadHTMLString:job.html baseURL:baseURL];
}

- (void)failActiveJobWithError:(NSError *)error {
  HtmlToPdfJob *job = _jobs.firstObject;
  if (!job) {
    return;
  }
  [_jobs removeObjectAtIndex:0];
  job.reject(RCTErrorUnspecified, error.localizedDescription, error);
  [self startNextJob];
}

- (void)webView:(WKWebView *)webView
    didFailProvisionalNavigation:(WKNavigation *)navigation
                       withError:(NSError *)error {
  [self webView:webView didFailNavigation:navigation withError:error];
}

- (void)webView:(WKWebView *)webView
    didFailNavigation:(WKNavigation *)navigation
            withError:(NSError *)error {
  // Cancelled means another navigation replaced this one, and that navigation
  // reports its own result.
  if ([error.domain isEqualToString:NSURLErrorDomain] &&
      error.code == NSURLErrorCancelled) {
    return;
  }
  [self failActiveJobWithError:error];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
  [self failActiveJobWithError:RCTErrorWithMessage(
                                   @"The web content process terminated.")];
}

- (void)webView:(WKWebView *)webView
    didFinishNavigation:(WKNavigation *)navigation {
  if (webView.isLoading)
    return;

  HtmlToPdfJob *job = _jobs.firstObject;
  if (!job) {
    return;
  }

  UIPrintPageRenderer *render = [[UIPrintPageRenderer alloc] init];
  [render addPrintFormatter:webView.viewPrintFormatter startingAtPageAtIndex:0];

  // Define the printableRect and paperRect
  // If the printableRect defines the printable area of the page
  CGRect paperRect = CGRectMake(0, 0, job.pdfSize.width, job.pdfSize.height);
  CGRect printableRect = UIEdgeInsetsInsetRect(paperRect, job.padding);

  [render setValue:[NSValue valueWithCGRect:paperRect] forKey:@"paperRect"];
  [render setValue:[NSValue valueWithCGRect:printableRect]
            forKey:@"printableRect"];

  NSInteger numberOfPages = 0;
  NSData *pdfData = [render printToPDF:&numberOfPages
                       backgroundColor:job.bgColor];

  if (!pdfData) {
    [self failActiveJobWithError:RCTErrorWithMessage(
                                     @"Failed to render the PDF.")];
    return;
  }

  [pdfData writeToFile:job.filePath atomically:YES];
  NSString *pdfBase64 =
      job.base64 ? [pdfData base64EncodedStringWithOptions:0] : @"";

  [_jobs removeObjectAtIndex:0];
  job.resolve(@{
    @"base64" : pdfBase64,
    @"numberOfPages" :
        [NSString stringWithFormat:@"%ld", (long)numberOfPages],
    @"filePath" : job.filePath,
  });
  [self startNextJob];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeHtmlToPdfSpecJSI>(params);
}

@end
