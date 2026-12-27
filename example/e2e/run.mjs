// Builds the example app with the e2e entry point, runs it on a simulator or
// emulator, and checks the PDFs it generates.
//
//   node e2e/run.mjs <android|ios> [path to an already built app]
//
// Needs poppler (pdfinfo, pdftotext) and, for Android, a running emulator.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const APP_ID = 'htmltopdf.example';
const PORT = 8099;
const TIMEOUT_MS = 3 * 60 * 1000;

const [platform, prebuiltApp] = process.argv.slice(2);
const example = join(import.meta.dirname, '..');
const output = join(import.meta.dirname, 'output', platform ?? '');

// Returns what the command printed, or nothing when its output is inherited.
const run = (command, args, options) =>
  execFileSync(command, args, {
    cwd: example,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 1024 ** 3,
    ...options,
  })?.trim();

const platforms = {
  android: {
    build() {
      const abi = run('adb', ['shell', 'getprop', 'ro.product.cpu.abi']);
      run(
        './gradlew',
        [
          ':app:assembleRelease',
          '-Pe2e',
          `-PreactNativeArchitectures=${abi}`,
          '--no-daemon',
          '--console=plain',
        ],
        { cwd: join(example, 'android'), stdio: 'inherit' }
      );
      return 'android/app/build/outputs/apk/release/app-release.apk';
    },
    launch(app) {
      run('adb', ['reverse', `tcp:${PORT}`, `tcp:${PORT}`]);
      run('adb', ['install', '-r', app]);
      run('adb', ['shell', 'am', 'force-stop', APP_ID]);
      run('adb', ['shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
    },
    screenshot: (file) =>
      writeFileSync(file, execFileSync('adb', ['exec-out', 'screencap', '-p'])),
    logs: () => run('adb', ['logcat', '-d', '-t', '300']),
  },
  ios: {
    build() {
      run(
        'xcodebuild',
        [
          ...['-workspace', 'ios/HtmlToPdfExample.xcworkspace'],
          ...['-scheme', 'HtmlToPdfExample'],
          ...['-configuration', 'Release'],
          ...['-destination', 'generic/platform=iOS Simulator'],
          ...['-derivedDataPath', 'ios/build'],
          '-quiet',
          'ARCHS=arm64',
        ],
        {
          stdio: 'inherit',
          env: { ...process.env, ENTRY_FILE: 'e2e/index.js' },
        }
      );
      return 'ios/build/Build/Products/Release-iphonesimulator/HtmlToPdfExample.app';
    },
    launch(app) {
      const { devices } = JSON.parse(
        run('xcrun', ['simctl', 'list', 'devices', 'available', '--json'])
      );
      const phones = Object.values(devices)
        .flat()
        .filter((device) => device.name.startsWith('iPhone'));
      const phone = phones.find((d) => d.state === 'Booted') ?? phones[0];
      assert(phone, 'No iPhone simulator is installed');

      run('xcrun', ['simctl', 'bootstatus', phone.udid, '-b']);
      run('xcrun', ['simctl', 'install', phone.udid, app]);
      run('xcrun', [
        ...['simctl', 'launch', '--terminate-running-process'],
        ...[phone.udid, APP_ID],
      ]);
    },
    screenshot: (file) =>
      run('xcrun', ['simctl', 'io', 'booted', 'screenshot', file]),
    logs: () =>
      run('xcrun', [
        ...['simctl', 'spawn', 'booted', 'log', 'show', '--last', '3m'],
        ...['--predicate', 'process == "HtmlToPdfExample"'],
      ]),
  },
};

function receiveResults() {
  return new Promise((resolve, reject) => {
    const server = createServer(async (request, response) => {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      response.end();
      stop();
      resolve(JSON.parse(Buffer.concat(chunks).toString()));
    });
    const timer = setTimeout(() => {
      stop();
      reject(new Error('The app did not report any results in time'));
    }, TIMEOUT_MS);
    const stop = () => {
      clearTimeout(timer);
      server.close();
    };
    server.once('error', reject);
    server.listen(PORT);
  });
}

function readPdf(name, result) {
  assert.equal(result.error, undefined, `${name} rejected`);
  const file = join(output, `${name}.pdf`);
  writeFileSync(file, Buffer.from(result.base64, 'base64'));

  const info = run('pdfinfo', [file]);
  const [, width, height] = info.match(/Page size:\s+([\d.]+) x ([\d.]+)/);
  const pages = Number(info.match(/Pages:\s+(\d+)/)[1]);
  assert.equal(result.pages, pages, `${name}: numberOfPages is wrong`);

  // Position of every word, in points from the top left of its page.
  const words = run('pdftotext', ['-bbox', file, '-'])
    .split('<page ')
    .slice(1)
    .map((page) =>
      [
        ...page.matchAll(
          /xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)<\/word>/g
        ),
      ].map(([, xMin, yMin, xMax, yMax, text]) => ({
        text,
        ...{ xMin: +xMin, yMin: +yMin, xMax: +xMax, yMax: +yMax },
      }))
    );

  return { pages, width: +width, height: +height, words };
}

const near = (actual, expected, message, tolerance = 2) =>
  assert(
    Math.abs(actual - expected) <= tolerance,
    `${message}: expected about ${expected}, got ${actual}`
  );

function checkResults(results) {
  const tests = {
    'overlapping calls each return their own PDF': () => {
      const expected = {
        first: ['First', 300, 400],
        second: ['Second', 500, 600],
        third: ['Third', 612, 792],
      };
      for (const [name, [text, width, height]] of Object.entries(expected)) {
        const pdf = readPdf(name, results[name]);
        assert.deepEqual(
          pdf.words.flat().map((word) => word.text),
          [text]
        );
        near(pdf.width, width, `${name} width`);
        near(pdf.height, height, `${name} height`);
      }
    },
    'height and width work on their own': () => {
      const heightOnly = readPdf('heightOnly', results.heightOnly);
      near(heightOnly.width, 612, 'default width');
      near(heightOnly.height, 500, 'height');
      const widthOnly = readPdf('widthOnly', results.widthOnly);
      near(widthOnly.width, 400, 'width');
      near(widthOnly.height, 792, 'default height');
    },
    'long documents span pages without losing text': () => {
      const pdf = readPdf('multiPage', results.multiPage);
      assert(pdf.pages > 1, 'expected more than one page');
      assert.deepEqual(
        pdf.words.flat().map((word) => word.text),
        Array.from({ length: 100 }, (_, i) => `Line${i + 1}`)
      );
    },
    'padding applies to every page': () => {
      const pdf = readPdf('padding', results.padding);
      assert(pdf.pages > 1, 'expected more than one page');
      assert.equal(pdf.words.flat().length, 100);
      pdf.words.forEach((words, index) => {
        near(words[0].xMin, 72, `page ${index + 1} left padding`);
        assert(words[0].yMin >= 71, `page ${index + 1} top padding`);
        assert(words.at(-1).yMax <= 721, `page ${index + 1} bottom padding`);
      });
    },
    'header and footer print on every page': () => {
      const pdf = readPdf('pageText', results.pageText);
      assert(pdf.pages > 1, 'expected more than one page');
      const header = ['Left', '&quot;Quoted\\Right&quot;'];
      const lines = pdf.words.flatMap((words, index) => {
        const page = `page ${index + 1}`;
        const footer = ['Page', `${index + 1}`, 'of', `${pdf.pages}`];
        const above = words.filter((word) => word.yMax <= 36);
        const below = words.filter((word) => word.yMin >= 756);
        assert.deepEqual(above.map((word) => word.text).sort(), header.sort());
        assert.deepEqual(
          below.map((word) => word.text),
          footer
        );
        near((below[0].xMin + below.at(-1).xMax) / 2, 306, `${page} footer`);
        const right = above.find((word) => word.text.includes('Right'));
        assert(right.xMin > 306 && right.xMax <= 612, `${page} header right`);
        return words.filter((word) => word.text.startsWith('Line'));
      });
      assert.equal(lines.length, 100);
    },
    'css page breaks work': () => {
      const pdf = readPdf('pageBreak', results.pageBreak);
      assert.deepEqual(
        pdf.words.map((words) => words.map((word) => word.text)),
        [['One'], ['Two']]
      );
    },
    'blocks stay whole with page-break-inside': () => {
      const pdf = readPdf('keepBlocks', results.keepBlocks);
      assert(pdf.pages > 1, 'expected more than one page');
      assert.equal(pdf.words.flat().length, 120);
      pdf.words.forEach((words, index) =>
        assert.equal(words.length % 3, 0, `page ${index + 1} splits a block`)
      );
    },
    'missing html rejects': () => {
      assert.match(results.missingHtml.error ?? '', /invalid html/i);
    },
  };

  let failed = false;
  for (const [name, test] of Object.entries(tests)) {
    try {
      test();
      console.log(`✓ ${name}`);
    } catch (error) {
      failed = true;
      console.error(`✗ ${name}\n  ${error.message}`);
    }
  }
  return !failed;
}

const target = platforms[platform];
assert(target, 'Usage: node e2e/run.mjs <android|ios> [app]');
mkdirSync(output, { recursive: true });

const app = prebuiltApp ?? target.build();
try {
  const results = receiveResults();
  // Launching can throw before anything awaits the results.
  results.catch(() => {});
  target.launch(app);
  process.exit(checkResults(await results) ? 0 : 1);
} catch (error) {
  console.error(error);
  target.screenshot(join(output, 'failure.png'));
  writeFileSync(join(output, 'failure.log'), target.logs());
  console.error(readFileSync(join(output, 'failure.log'), 'utf8').slice(-8000));
  process.exit(1);
}
