import { TurboModuleRegistry, type TurboModule } from 'react-native';

/**
 * A line of text printed on every page. `{page}` and `{pages}` are replaced with
 * the current page number and the total number of pages.
 */
export interface PDFPageText {
  left?: string;
  center?: string;
  right?: string;
  fontSize?: number;
}

export interface PDFOptions {
  html: string;
  fileName?: string;
  width?: number;
  height?: number;
  base64?: boolean;
  padding?: number;
  paddingTop?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  paddingRight?: number;
  header?: PDFPageText;
  footer?: PDFPageText;
  bgColor?: string;
  directory?: string;
  baseURL?: string;
  shouldPrintBackgrounds?: boolean;
}

export interface PDFResult {
  filePath: string;
  base64?: string;
  numberOfPages?: number;
}

export interface Spec extends TurboModule {
  convert(options: PDFOptions): Promise<PDFResult>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('HtmlToPdf');
