/**
 * AI providers. Adding one means implementing `Provider` and listing it in
 * PROVIDERS; the learning app and the tool prompts do not change.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';

export interface Env {
  ANTHROPIC_API_KEY?: string;
  /** Comma-separated origins allowed to call this Worker, e.g. https://name.github.io */
  ALLOWED_ORIGINS?: string;
  /** Optional shared code the app must send in the x-jogger-access header. */
  ACCESS_CODE?: string;
  /** Requests per minute per client IP (best effort, per Worker instance). Default 30. */
  RATE_LIMIT_PER_MIN?: string;
  /** Override the default model. */
  DEFAULT_MODEL?: string;
}

export type Effort = 'low' | 'medium' | 'high';

export interface ProviderRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  model: string;
  effort: Effort;
  maxTokens: number;
}

export interface ProviderResult<T> {
  output: T;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public code: 'refused' | 'malformed' | 'upstream' | 'rate_limited' | 'auth' | 'truncated',
    public status = 502,
  ) {
    super(message);
  }
}

export interface Provider {
  id: string;
  name: string;
  models: string[];
  defaultModel(env: Env): string;
  configured(env: Env): boolean;
  run<T>(req: ProviderRequest<T>, env: Env): Promise<ProviderResult<T>>;
}

export const anthropicProvider: Provider = {
  id: 'anthropic',
  name: 'Anthropic (Claude)',
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  defaultModel: (env) => (env.DEFAULT_MODEL && anthropicProvider.models.includes(env.DEFAULT_MODEL) ? env.DEFAULT_MODEL : 'claude-opus-5-5'),
  configured: (env) => !!env.ANTHROPIC_API_KEY,
  async run<T>(req: ProviderRequest<T>, env: Env): Promise<ProviderResult<T>> {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    let res;
    try {
      res = await client.beta.messages.parse({
        model: req.model,
        max_tokens: req.maxTokens,
        // If a safety classifier declines, the API retries on a fallback model automatically.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
        output_config: { format: betaZodOutputFormat(req.schema), effort: req.effort },
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
        throw new ProviderError('The Worker’s Anthropic API key was rejected.', 'auth', 502);
      if (e instanceof Anthropic.RateLimitError) throw new ProviderError('The AI provider is rate limiting requests. Try again shortly.', 'rate_limited', 429);
      if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`The AI provider rejected the request: ${e.message}`, 'upstream', 502);
      if (e instanceof Anthropic.APIError) throw new ProviderError(`AI provider error (${e.status ?? 'network'}).`, 'upstream', 502);
      throw new ProviderError('The model returned output that did not match the expected format.', 'malformed', 502);
    }
    if (res.stop_reason === 'refusal') throw new ProviderError('The model declined this request.', 'refused', 422);
    if (res.stop_reason === 'max_tokens') throw new ProviderError('The response was cut off. Try a shorter request.', 'truncated', 502);
    if (res.parsed_output == null) throw new ProviderError('The model returned output that did not match the expected format.', 'malformed', 502);
    return {
      output: res.parsed_output as T,
      model: res.model,
      usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
    };
  },
};

export const PROVIDERS: Provider[] = [anthropicProvider];
