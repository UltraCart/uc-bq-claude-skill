import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { composeReportMarkdown } from '../../src/lib/pdf';

const ANALYSIS = '# Orders by Payment Method\n\n## Summary\n\nCards lead.\n';

describe('composeReportMarkdown', () => {
  it('leaves the analysis alone without a chart', () => {
    assert.equal(composeReportMarkdown(ANALYSIS), ANALYSIS);
    assert.equal(composeReportMarkdown(ANALYSIS, undefined, true), ANALYSIS);
  });

  it('puts the chart after the first heading by default', () => {
    assert.equal(
      composeReportMarkdown(ANALYSIS, 'chart.png'),
      '# Orders by Payment Method\n\n![Chart](chart.png)\n\n## Summary\n\nCards lead.\n',
    );
  });

  it('keeps a chart the analysis already shows, by default', () => {
    const shown = '# Title\n\n![Chart](chart.png)\n\nText.\n';
    assert.equal(composeReportMarkdown(shown, 'chart.png'), shown);
  });

  it('puts the chart before the analysis without a heading', () => {
    assert.equal(composeReportMarkdown('Just text.\nMore.\n', 'chart.png'), '![Chart](chart.png)\n\nJust text.\nMore.\n');
  });

  it('chart first: the title and chart, a page break, then the analysis', () => {
    assert.equal(
      composeReportMarkdown(ANALYSIS, 'chart.png', true),
      '# Orders by Payment Method\n\n![Chart](chart.png)\n\n<div class="page-break"></div>\n\n## Summary\n\nCards lead.\n',
    );
  });

  it('chart first: takes out the analysis\'s own image of the chart, so it prints once', () => {
    const shown = '# Title\n\n![Payment mix](./chart.png)\n\nText.\n\n![Other](other.png)\n';
    assert.equal(
      composeReportMarkdown(shown, 'chart.png', true),
      '# Title\n\n![Chart](chart.png)\n\n<div class="page-break"></div>\n\nText.\n\n![Other](other.png)\n',
    );
  });

  it('chart first without a heading: the chart, a page break, then the analysis', () => {
    assert.equal(
      composeReportMarkdown('Text.\n', 'chart.png', true),
      '![Chart](chart.png)\n\n<div class="page-break"></div>\n\nText.\n',
    );
  });
});
