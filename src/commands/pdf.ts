import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig, resolveMerchant } from '../lib/config';
import { loadManifest } from '../lib/manifest';
import { generatePdf } from '../lib/pdf';

/**
 * Builds report.pdf from a report's existing analysis and chart, without
 * querying or rendering again. For when the analysis was written outside
 * `run` (an agent that writes report.md itself after `run --no-analysis`), or
 * to lay the PDF out again.
 */
export const pdfCommand = new Command('pdf')
  .description('Build report.pdf from a report\'s existing analysis (report.md) and chart')
  .argument('<report-name>', 'Name of the report directory under the reports folder')
  .option('--chart-first', 'Put the chart alone on the first page, the analysis after it')
  .option('--landscape', 'Landscape pages')
  .action(async (reportName: string, options, command: Command) => {
    try {
      if (reportName.includes('..') || reportName.includes('/') || reportName.includes('\\')) {
        throw new Error('Invalid report name');
      }
      const config = loadConfig();
      const globalOpts = command.optsWithGlobals ? command.optsWithGlobals() : (command.parent?.opts() || {});
      const merchant = resolveMerchant(config, globalOpts.merchant);
      const reportDir = path.join(path.resolve(merchant.default_output_dir), reportName);
      if (!fs.existsSync(reportDir)) {
        throw new Error(`Report directory not found: ${path.relative(process.cwd(), reportDir)}`);
      }

      const manifest = loadManifest(reportDir);
      const analysisConfig = manifest.analysis || {};
      const outputFile = analysisConfig.output_file || 'report.md';
      if (path.isAbsolute(outputFile) || outputFile.split(/[\\/]/).includes('..')) {
        throw new Error(`analysis.output_file "${outputFile}" must stay inside the report directory`);
      }
      const markdownPath = path.join(reportDir, outputFile);
      if (!fs.existsSync(markdownPath)) {
        throw new Error(`No analysis to build from: ${path.relative(process.cwd(), markdownPath)} doesn't exist. Write it first.`);
      }
      const chartPng = path.join(reportDir, 'chart.png');
      const pdfPath = path.join(reportDir, 'report.pdf');

      await generatePdf({
        markdownPath,
        outputPath: pdfPath,
        chartPngPath: fs.existsSync(chartPng) ? chartPng : undefined,
        landscape: options.landscape ?? analysisConfig.landscape ?? false,
        chartFirst: options.chartFirst ?? analysisConfig.chart_first ?? false,
      });
      if (!fs.existsSync(chartPng)) console.log('  (no chart.png in the report; the PDF has the analysis only)');
      console.log(`  PDF: ${path.relative(process.cwd(), pdfPath)}`);
    } catch (err: any) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
  });
