import { BigQuery } from '@google-cloud/bigquery';
import { execFileSync } from 'child_process';
import { OAuth2Client } from 'google-auth-library';

/**
 * Every BigQuery client uc-bq makes comes from here.
 *
 * By default it is Google's own client with Application Default Credentials,
 * exactly as before.
 *
 * With UC_BQ_API_ENDPOINT set, the client talks to that endpoint instead of
 * bigquery.googleapis.com, and its bearer token is whatever UC_BQ_TOKEN_CMD
 * prints. This is how a managed UltraCart agent uses its warehouse: through
 * UltraCart's BigQuery proxy on the LLM gateway, with the agent's own gateway
 * key, and no Google credential on the machine.
 *
 *   UC_BQ_API_ENDPOINT=https://agent-llm.ultracartstorefront.com
 *   UC_BQ_TOKEN_CMD="uc-broker token gateway --plain"
 */
export const ENDPOINT_ENV = 'UC_BQ_API_ENDPOINT';
export const TOKEN_CMD_ENV = 'UC_BQ_TOKEN_CMD';

/** How long a token from the command is reused before running it again. */
const TOKEN_REUSE_MS = 60_000;

export interface GatewaySettings {
  apiEndpoint: string;
  tokenCommand: string;
}

/** The gateway settings from the environment, or null to use Google directly. */
export function gatewaySettings(env: NodeJS.ProcessEnv = process.env): GatewaySettings | null {
  const apiEndpoint = env[ENDPOINT_ENV]?.trim();
  if (!apiEndpoint) return null;
  const tokenCommand = env[TOKEN_CMD_ENV]?.trim();
  if (!tokenCommand) {
    throw new Error(`${ENDPOINT_ENV} is set, so ${TOKEN_CMD_ENV} must name the command that prints the token for it.`);
  }
  return { apiEndpoint, tokenCommand };
}

/** Runs the token command and returns what it printed, trimmed. */
export function runTokenCommand(command: string): string {
  let output: string;
  try {
    output = execFileSync('/bin/sh', ['-c', command], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 });
  } catch {
    // The command's own output may hold a token or a secret: never repeat it.
    throw new Error(`The BigQuery token command (${TOKEN_CMD_ENV}) failed. The warehouse is not available right now.`);
  }
  const token = output.trim();
  if (!token) throw new Error(`The BigQuery token command (${TOKEN_CMD_ENV}) printed nothing.`);
  return token;
}

/** An auth client whose token comes from the command, refreshed every minute or after a refusal. */
export function commandAuthClient(command: string, run: (command: string) => string = runTokenCommand): OAuth2Client {
  // The default eager refresh (5 minutes before expiry) would re-run the command on every call
  // with a one-minute token; a gateway refusal (401) still forces a fresh one.
  const client = new OAuth2Client({ eagerRefreshThresholdMillis: 5_000, forceRefreshOnFailure: true });
  client.refreshHandler = async () => ({
    access_token: run(command),
    expiry_date: Date.now() + TOKEN_REUSE_MS,
  });
  return client;
}

export function createBigQuery(projectId: string, env: NodeJS.ProcessEnv = process.env): BigQuery {
  const gateway = gatewaySettings(env);
  if (!gateway) return new BigQuery({ projectId });
  return new BigQuery({
    projectId,
    apiEndpoint: gateway.apiEndpoint,
    authClient: commandAuthClient(gateway.tokenCommand),
  });
}
