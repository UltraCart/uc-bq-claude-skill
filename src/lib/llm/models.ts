const MODEL_DEFAULTS: Record<string, { analysis: string; schemaFilter: string }> = {
  anthropic: {
    analysis: 'claude-sonnet-5-5',
    schemaFilter: 'claude-haiku-5-5',
  },
  openai: {
    analysis: 'gpt-4o',
    schemaFilter: 'gpt-4o-mini',
  },
  grok: {
    analysis: 'grok-2',
    schemaFilter: 'grok-2',
  },
  bedrock: {
    analysis: 'anthropic.claude-sonnet-5-5',
    schemaFilter: 'anthropic.claude-haiku-5-5',
  },
  gemini: {
    analysis: 'gemini-2.0-flash',
    schemaFilter: 'gemini-2.0-flash-lite',
  },
};

export function getDefaultModels(provider: string): { analysis: string; schemaFilter: string } {
  const defaults = MODEL_DEFAULTS[provider];
  if (!defaults) {
    throw new Error(`Unknown provider "${provider}". Supported: ${Object.keys(MODEL_DEFAULTS).join(', ')}`);
  }
  return { ...defaults };
}
