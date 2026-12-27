# react-native-html-to-pdf

Convert html strings to PDF documents using React Native

## Installation

```sh
npm install react-native-html-to-pdf
```

### Architecture support

Version 1.x only supports the [New Architecture](https://reactnative.dev/architecture/landing-page). If your app still uses the legacy architecture, install version 0.12 instead:

```sh
npm install react-native-html-to-pdf@0.12.0
```

The error `TurboModuleRegistry.getEnforcing(...): 'HtmlToPdf' could not be found` usually means one of two things: the New Architecture is disabled, or the native app was not rebuilt after installing the package. Run `pod install` for iOS, then rebuild the app.

## Usage

```javascript
import React, { Component } from 'react';

import { Text, TouchableHighlight, View } from 'react-native';

import { generatePDF } from 'react-native-html-to-pdf';

export default class Example extends Component {
  async createPDF() {
    let options = {
      html: '<h1>PDF TEST</h1>',
      fileName: 'test',
      base64: true,
    };

    let results = await generatePDF(options);
    console.log(results);
  }

  render() {
    return (
      <View>
        <TouchableHighlight onPress={this.createPDF}>
          <Text>Create PDF</Text>
        </TouchableHighlight>
      </View>
    );
  }
}
```

## Options

| Param       | Type      | Default                 | Note                                                                                                                                                       |
| ----------- | --------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `html`      | `string`  |                         | HTML string to be converted                                                                                                                                |
| `fileName`  | `string`  | Random                  | Custom Filename excluding .pdf extension                                                                                                                   |
| `base64`    | `boolean` | false                   | return base64 string of pdf file (not recommended)                                                                                                         |
| `directory` | `string`  | default cache directory | Directory where the file will be created (`Documents` folder in example above). Please note, on iOS `Documents` is the only custom value that is accepted. |
| `height`    | number    | 792                     | Set document height (points)                                                                                                                               |
| `width`     | number    | 612                     | Set document width (points)                                                                                                                                |

#### Padding

| Param           | Type   | Default                 | Note                                                          |
| --------------- | ------ | ----------------------- | ------------------------------------------------------------- |
| `paddingLeft`   | number | 10 on iOS, 0 on Android | Outer left padding (points)                                   |
| `paddingRight`  | number | 10 on iOS, 0 on Android | Outer right padding (points)                                  |
| `paddingTop`    | number | 10 on iOS, 0 on Android | Outer top padding (points)                                    |
| `paddingBottom` | number | 10 on iOS, 0 on Android | Outer bottom padding (points)                                 |
| `padding`       | number |                         | Outer padding for all sides (points), overrides options above |

On Android, an `@page` margin in your own CSS takes priority over the padding options.

#### Header and footer

| Param    | Type          | Note                                     |
| -------- | ------------- | ---------------------------------------- |
| `header` | `PDFPageText` | Text in the top padding of every page    |
| `footer` | `PDFPageText` | Text in the bottom padding of every page |

`PDFPageText` takes the strings `left`, `center` and `right`, and a `fontSize` in points (10 by default). `{page}` and `{pages}` are replaced with the page number and the total number of pages:

```javascript
await generatePDF({
  html,
  padding: 48,
  header: { left: 'Invoice 1042', right: 'Acme Inc.' },
  footer: { center: 'Page {page} of {pages}' },
});
```

Both are plain text on a single line, so HTML and images don't work here. `paddingTop` defaults to 36 with a header, and `paddingBottom` defaults to 36 with a footer. If you set the padding yourself, leave enough room for the text.

On Android this needs WebView 131 or newer. Older versions create the PDF without the header and footer. Devices get WebView updates from the Play Store, but emulators often have an old version.

#### iOS Only

| Param     | Type   | Default | Note                            |
| --------- | ------ | ------- | ------------------------------- |
| `bgColor` | string | #F6F5F0 | Background color in Hexadecimal |

## Multi-page documents

Long content continues on the next page. Use CSS to control where pages break:

```css
/* Start a new page before every chapter */
.chapter {
  page-break-before: always;
}

/* Don't split a card over two pages */
.card {
  page-break-inside: avoid;
}
```

Use the `padding` options for the space around each page, because iOS ignores `@page` margins. Tables behave differently on iOS:

- `page-break-inside: avoid` has no effect on table rows, so a row can be split over two pages. Use `div` elements for rows that need to stay whole.
- A `<thead>` prints only once. Android repeats it on every page.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
