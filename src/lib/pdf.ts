import * as fs from 'fs';
import * as path from 'path';
import { mdToPdf } from 'md-to-pdf';

export interface PdfOptions {
  markdownPath: string;
  outputPath: string;
  chartPngPath?: string;
  landscape?: boolean;
  /** The chart alone on the first page (under the report's title), the analysis from page two. */
  chartFirst?: boolean;
}

const PAGE_BREAK = '<div class="page-break"></div>';

/** Escapes a string for use inside a RegExp. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The markdown the PDF is made from: the analysis with the chart placed in it.
 *
 * - Default: the chart after the first heading, unless the analysis already
 *   shows it (an `![Chart]` image), where it stays.
 * - chartFirst: the first heading and the chart, then a page break, then the
 *   rest of the analysis. Any image of the same chart file in the analysis is
 *   taken out, so the chart isn't printed twice.
 */
export function composeReportMarkdown(markdown: string, chartFile?: string, chartFirst = false): string {
  if (!chartFile) return markdown;
  const chartRef = `![Chart](${chartFile})`;

  if (chartFirst) {
    const sameChart = new RegExp(`^\\s*!\\[[^\\]]*\\]\\(\\s*(\\./)?${escapeRegExp(chartFile)}\\s*\\)\\s*$`, 'gm');
    let body = markdown.replace(sameChart, '').replace(/^\s+/, '');
    let title = '';
    const heading = /^#\s.*(\r?\n|$)/.exec(body);
    if (heading) {
      title = heading[0].trimEnd();
      body = body.slice(heading[0].length).replace(/^\s+/, '');
    }
    return [title, chartRef, PAGE_BREAK, body.trimEnd()].filter((part) => part !== '').join('\n\n') + '\n';
  }

  if (markdown.includes('![Chart]') || markdown.includes('![chart]')) return markdown;
  // Insert chart after the first heading
  const firstHeadingEnd = markdown.indexOf('\n', markdown.indexOf('#'));
  if (markdown.includes('#') && firstHeadingEnd > 0) {
    return markdown.substring(0, firstHeadingEnd + 1) + '\n' + chartRef + '\n' + markdown.substring(firstHeadingEnd + 1);
  }
  return chartRef + '\n\n' + markdown;
}

export async function generatePdf(options: PdfOptions): Promise<string> {
  const source = fs.readFileSync(options.markdownPath, 'utf-8');
  const chartFile =
    options.chartPngPath && fs.existsSync(options.chartPngPath) ? path.basename(options.chartPngPath) : undefined;
  const markdown = composeReportMarkdown(source, chartFile, options.chartFirst ?? false);

  const pdf = await mdToPdf(
    { content: markdown },
    {
      // Images (the chart among them) resolve against the report's folder.
      basedir: path.dirname(options.markdownPath),
      pdf_options: {
        format: 'Letter',
        landscape: options.landscape ?? false,
        margin: { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' },
        printBackground: true,
      },
      css: `
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; font-size: 12px; line-height: 1.6; color: #333; }
        h1 { font-size: 22px; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 16px; }
        h2 { font-size: 17px; color: #444; margin-top: 24px; }
        h3 { font-size: 14px; color: #555; }
        table { border-collapse: collapse; width: 100%; margin: 12px 0; }
        th, td { border: 1px solid #ddd; padding: 6px 10px; text-align: left; font-size: 11px; }
        th { background: #f5f5f5; font-weight: 600; }
        img { max-width: 100%; height: auto; margin: 16px 0; }
        strong { color: #222; }
        ol, ul { margin: 8px 0; padding-left: 24px; }
        li { margin: 4px 0; }
        .page-break { break-after: page; page-break-after: always; }
      `,
    }
  );

  if (!pdf.content) throw new Error('the PDF renderer produced no output');
  fs.writeFileSync(options.outputPath, pdf.content);
  return options.outputPath;
}
