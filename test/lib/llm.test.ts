import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createProvider } from '../../src/lib/llm';
import { getDefaultModels } from '../../src/lib/llm/models';

/**
 * Provider construction only — no network calls. These guard the dispatch
 * logic and the argument checks, which is where a misconfigured provider
 * surfaces as a confusing error much later in a report run.
 *
 * This also exercises the lazy require() inside createProvider, which is why
 * the suite compiles to CommonJS: under ESM that require would be undefined.
 */
describe('createProvider', () => {
  it('constructs each supported provider', () => {
    assert.ok(createProvider('anthropic', { apiKey: 'test-key' }));
    assert.ok(createProvider('openai', { apiKey: 'test-key' }));
    assert.ok(createProvider('grok', { apiKey: 'test-key' }));
    assert.ok(createProvider('gemini', { apiKey: 'test-key' }));
    assert.ok(createProvider('bedrock', {}));
  });

  it('rejects an unknown provider and names the supported ones', () => {
    assert.throws(
      () => createProvider('not-a-provider', { apiKey: 'k' }),
      (err: Error) => {
        assert.match(err.message, /Unknown LLM provider/);
        assert.match(err.message, /anthropic/);
        return true;
      },
    );
  });

  it('requires an api key for the key-based providers', () => {
    for (const provider of ['anthropic', 'openai', 'grok', 'gemini']) {
      assert.throws(
        () => createProvider(provider, {}),
        /requires an API key/,
        `${provider} should require an API key`,
      );
    }
  });

  it('does not require an api key for bedrock', () => {
    // Bedrock authenticates through the AWS credential chain.
    assert.ok(createProvider('bedrock', {}));
  });

  it('accepts a region for bedrock', () => {
    assert.ok(createProvider('bedrock', { region: 'us-west-2' }));
  });

  it('accepts a custom baseUrl for openai-compatible providers', () => {
    assert.ok(createProvider('openai', { apiKey: 'k', baseUrl: 'https://example.test/v1' }));
    assert.ok(createProvider('grok', { apiKey: 'k', baseUrl: 'https://example.test/v1' }));
  });

  it('returns objects exposing the provider interface', () => {
    const provider = createProvider('anthropic', { apiKey: 'test-key' });
    assert.equal(typeof provider.complete, 'function');
  });
});

describe('getDefaultModels', () => {
  it('returns analysis and schema-filter models for each provider', () => {
    for (const provider of ['anthropic', 'openai', 'grok', 'bedrock', 'gemini']) {
      const models = getDefaultModels(provider);
      assert.ok(models, `${provider} should have defaults`);
      assert.equal(typeof models.analysis, 'string', `${provider}.analysis`);
      assert.equal(typeof models.schemaFilter, 'string', `${provider}.schemaFilter`);
      assert.ok(models.analysis.length > 0, `${provider}.analysis should be non-empty`);
      assert.ok(models.schemaFilter.length > 0, `${provider}.schemaFilter should be non-empty`);
    }
  });

  it('throws on an unknown provider', () => {
    assert.throws(() => getDefaultModels('nope'), /Unknown provider/);
  });

  it('returns a fresh object each call, so callers cannot mutate the defaults', () => {
    const first = getDefaultModels('anthropic');
    first.analysis = 'mutated';
    assert.notEqual(getDefaultModels('anthropic').analysis, 'mutated');
  });

  it('covers exactly the providers createProvider supports', () => {
    // Drift here means a provider can be constructed but has no default
    // models, which fails only once someone actually runs an analysis.
    for (const provider of ['anthropic', 'openai', 'grok', 'bedrock', 'gemini']) {
      assert.doesNotThrow(() => getDefaultModels(provider), `${provider} missing from MODEL_DEFAULTS`);
    }
  });
});

describe('default models', () => {
  it('uses the current Sonnet and Haiku on anthropic and bedrock', () => {
    assert.deepEqual(getDefaultModels('anthropic'), {
      analysis: 'claude-sonnet-5-5',
      schemaFilter: 'claude-haiku-5-5',
    });
    assert.deepEqual(getDefaultModels('bedrock'), {
      analysis: 'anthropic.claude-sonnet-5-5',
      schemaFilter: 'anthropic.claude-haiku-5-5',
    });
  });
});

describe('AnthropicProvider request body', () => {
  it('never sends temperature (rejected on API version 2026-10-21)', async () => {
    const realFetch = globalThis.fetch;
    let body: any;
    let headers: Headers | undefined;
    globalThis.fetch = (async (_url: any, init: any) => {
      body = JSON.parse(init.body);
      headers = new Headers(init.headers);
      return new Response(
        JSON.stringify({
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'claude-haiku-5-5',
          content: [
            { type: 'thinking', thinking: '', signature: 'sig' },
            { type: 'text', text: 'hello' },
          ],
          stop_reason: 'end_turn',
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    try {
      const provider = createProvider('anthropic', { apiKey: 'test-key' });
      const text = await provider.complete(
        [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'hi' },
        ],
        { model: 'claude-haiku-5-5', maxTokens: 16000, temperature: 0 },
      );
      assert.equal(text, 'hello', 'thinking blocks are skipped, text is returned');
      assert.equal(body.model, 'claude-haiku-5-5');
      assert.equal(body.max_tokens, 16000);
      assert.equal(body.system, 'sys');
      assert.ok(!('temperature' in body), 'temperature must not be sent');
      assert.equal(headers?.get('anthropic-version'), '2026-10-21');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('BedrockProvider', () => {
  async function captureConverse(model: string, content: Array<Record<string, unknown>>) {
    const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
    const realSend = BedrockRuntimeClient.prototype.send;
    let input: any;
    BedrockRuntimeClient.prototype.send = async (command: any) => {
      input = command.input;
      return { output: { message: { role: 'assistant', content } } };
    };
    try {
      const provider = createProvider('bedrock', { region: 'us-east-1' });
      const text = await provider.complete([{ role: 'user', content: 'hi' }], {
        model,
        maxTokens: 16000,
        temperature: 0,
      });
      return { input, text };
    } finally {
      BedrockRuntimeClient.prototype.send = realSend;
    }
  }

  it('drops temperature for Claude models and skips reasoning blocks', async () => {
    const { input, text } = await captureConverse('anthropic.claude-haiku-5-5', [
      { reasoningContent: { reasoningText: { text: 'thinking' } } },
      { text: 'filtered' },
    ]);
    assert.equal(text, 'filtered');
    assert.ok(!('temperature' in input.inferenceConfig));
  });

  it('keeps temperature for non-Claude models', async () => {
    const { input, text } = await captureConverse('amazon.nova-pro-v1:0', [{ text: 'ok' }]);
    assert.equal(text, 'ok');
    assert.equal(input.inferenceConfig.temperature, 0);
  });

  it('recognises Claude model ID forms', () => {
    const { isClaudeModel } = require('../../src/lib/llm/bedrock') as typeof import('../../src/lib/llm/bedrock');
    assert.ok(isClaudeModel('anthropic.claude-sonnet-5-5'));
    assert.ok(isClaudeModel('us.anthropic.claude-sonnet-5-5'));
    assert.ok(isClaudeModel('arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-haiku-5-5'));
    assert.ok(!isClaudeModel('amazon.nova-pro-v1:0'));
    assert.ok(!isClaudeModel('meta.llama3-70b-instruct-v1:0'));
  });
});
