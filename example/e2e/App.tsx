import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { generatePDF, type PDFOptions } from 'react-native-html-to-pdf';

// Generates PDFs and posts them to e2e/run.mjs, which checks their contents.
const RESULTS_URL = 'http://localhost:8099/results';

const page = (body: string) =>
  `<!DOCTYPE html><html><head><style>* { margin: 0; padding: 0; }</style></head><body>${body}</body></html>`;

const paragraphs = Array.from(
  { length: 100 },
  (_, i) => `<p style="line-height: 30px">Line${i + 1}</p>`
).join('');

// Every block has three lines, so page breaks would split some of them.
const blocks = Array.from(
  { length: 40 },
  (_, i) =>
    `<div style="page-break-inside: avoid">${`<p style="line-height: 31px">Block${i}</p>`.repeat(3)}</div>`
).join('');

const run = async (options: Partial<PDFOptions>) => {
  try {
    const pdf = await generatePDF({ base64: true, ...options } as PDFOptions);
    return { pages: Number(pdf.numberOfPages), base64: pdf.base64 };
  } catch (error) {
    return { error: String(error) };
  }
};

async function runAll() {
  const [first, second, third] = await Promise.all([
    run({ html: page('First'), width: 300, height: 400 }),
    run({ html: page('Second'), width: 500, height: 600 }),
    run({ html: page('Third') }),
  ]);

  return {
    first,
    second,
    third,
    heightOnly: await run({ html: page('HeightOnly'), height: 500 }),
    widthOnly: await run({ html: page('WidthOnly'), width: 400 }),
    multiPage: await run({ html: page(paragraphs), padding: 0 }),
    padding: await run({ html: page(paragraphs), padding: 72 }),
    pageText: await run({
      html: page(paragraphs),
      header: { left: 'Left', right: '"Quoted\\Right"', fontSize: 14 },
      footer: { center: 'Page {page} of {pages}' },
    }),
    pageBreak: await run({
      html: page('<p style="page-break-after: always">One</p><p>Two</p>'),
    }),
    keepBlocks: await run({ html: page(blocks) }),
    missingHtml: await run({}),
  };
}

export default function App() {
  const [status, setStatus] = useState('Running');

  useEffect(() => {
    runAll()
      .then((results) =>
        fetch(RESULTS_URL, { method: 'POST', body: JSON.stringify(results) })
      )
      .then(() => setStatus('Done'))
      .catch((error) => setStatus(String(error)));
  }, []);

  return <Text style={styles.status}>{status}</Text>;
}

const styles = StyleSheet.create({
  status: { marginTop: 100 },
});
