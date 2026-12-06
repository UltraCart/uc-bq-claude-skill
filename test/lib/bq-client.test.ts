import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { commandAuthClient, createBigQuery, gatewaySettings, runTokenCommand } from '../../src/lib/bq-client';

describe('gatewaySettings', () => {
  it('is null without UC_BQ_API_ENDPOINT, so Google is used directly as before', () => {
    assert.equal(gatewaySettings({}), null);
    assert.equal(gatewaySettings({ UC_BQ_API_ENDPOINT: '  ' }), null);
  });

  it('needs a token command when an endpoint is set', () => {
    assert.throws(() => gatewaySettings({ UC_BQ_API_ENDPOINT: 'https://gw.example' }), /UC_BQ_TOKEN_CMD must name the command/);
    assert.deepEqual(
      gatewaySettings({ UC_BQ_API_ENDPOINT: 'https://gw.example', UC_BQ_TOKEN_CMD: 'printf tok' }),
      { apiEndpoint: 'https://gw.example', tokenCommand: 'printf tok' },
    );
  });
});

describe('runTokenCommand', () => {
  it('returns what the command printed, trimmed', () => {
    assert.equal(runTokenCommand('printf "  ucak_abc\\n"'), 'ucak_abc');
  });

  it('fails without repeating the command output', () => {
    assert.throws(() => runTokenCommand('echo secret-value; exit 3'), (error: Error) => {
      assert.match(error.message, /token command \(UC_BQ_TOKEN_CMD\) failed/);
      assert.doesNotMatch(error.message, /secret-value/);
      return true;
    });
    assert.throws(() => runTokenCommand('true'), /printed nothing/);
  });
});

describe('commandAuthClient', () => {
  it('sends the command token as the bearer token and reuses it within a minute', async () => {
    let runs = 0;
    const client = commandAuthClient('ignored', () => `tok-${++runs}`);
    const first = await client.getRequestHeaders();
    const second = await client.getRequestHeaders();
    assert.equal(first.get('authorization'), 'Bearer tok-1');
    assert.equal(second.get('authorization'), 'Bearer tok-1');
    assert.equal(runs, 1);
  });
});

describe('createBigQuery through a gateway', () => {
  it('sends BigQuery calls to UC_BQ_API_ENDPOINT with the command token, not to Google', async () => {
    const seen: Array<{ url: string; authorization: string }> = [];
    const server = createServer((req, res) => {
      seen.push({ url: req.url ?? '', authorization: String(req.headers.authorization ?? '') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ kind: 'bigquery#datasetList', datasets: [{ datasetReference: { projectId: 'ultracart-dw-demo1', datasetId: 'ultracart_dw' } }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const bq = createBigQuery('ultracart-dw-demo1', {
        UC_BQ_API_ENDPOINT: `http://127.0.0.1:${port}`,
        UC_BQ_TOKEN_CMD: 'printf ucak_gateway_key',
      });
      const [datasets] = await bq.getDatasets();
      assert.deepEqual(datasets.map((d) => d.id), ['ultracart_dw']);
      assert.equal(seen.length, 1);
      assert.match(seen[0]!.url, /^\/bigquery\/v2\/projects\/ultracart-dw-demo1\/datasets/);
      assert.equal(seen[0]!.authorization, 'Bearer ucak_gateway_key');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
