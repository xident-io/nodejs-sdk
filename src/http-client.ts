import { XidentConfig } from './config.js';
import {
  AuthenticationError,
  NetworkError,
  NotFoundError,
  RateLimitError,
  ServerError,
  ValidationError,
  XidentError,
} from './errors/index.js';

/**
 * Injectable transport function signature.
 *
 * Matches the native fetch signature so the real fetch works as a drop-in,
 * but allows test mocks with pre-canned responses.
 */
export type Transport = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

/** Pagination block inside the envelope's `meta`, present on list endpoints. */
interface EnvelopePagination {
  page?: number;
  per_page?: number;
  total?: number;
  total_pages?: number;
}

/** Parsed API response envelope. */
interface ApiEnvelope {
  success: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string };
  meta?: {
    request_id?: string;
    timestamp?: string;
    pagination?: EnvelopePagination;
  };
}

/**
 * HTTP transport layer using native fetch (Node 18+).
 *
 * Not part of the public API. Use Xident client instead.
 */
export class HttpClient {
  private readonly transport: Transport;

  constructor(
    private readonly config: XidentConfig,
    transport?: Transport,
  ) {
    this.transport = transport ?? globalThis.fetch.bind(globalThis);
  }

  async get(
    path: string,
    queryParams?: Record<string, string | number>,
  ): Promise<ApiEnvelope> {
    return this.request('GET', path, undefined, queryParams);
  }

  async post(
    path: string,
    body?: Record<string, unknown>,
  ): Promise<ApiEnvelope> {
    return this.request('POST', path, body);
  }

  async patch(
    path: string,
    body?: Record<string, unknown>,
  ): Promise<ApiEnvelope> {
    return this.request('PATCH', path, body);
  }

  async delete(path: string): Promise<ApiEnvelope> {
    return this.request('DELETE', path);
  }

  private async request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    queryParams?: Record<string, string | number>,
  ): Promise<ApiEnvelope> {
    const url = this.buildUrl(path, queryParams);
    const headers = this.buildHeaders(body);
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(this.config.timeout),
    };

    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    const response = await this.executeWithRetry(url, init);
    const text = await response.text();
    const envelope = this.parseEnvelope(text);

    if (!envelope.success) {
      this.throwError(envelope, response.status, response.headers);
    }

    return envelope;
  }

  private buildUrl(
    path: string,
    queryParams?: Record<string, string | number>,
  ): string {
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    let url = `${this.config.apiUrl}/${cleanPath}`;

    if (queryParams && Object.keys(queryParams).length > 0) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(queryParams)) {
        params.set(key, String(value));
      }
      url += `?${params.toString()}`;
    }

    return url;
  }

  private buildHeaders(
    body?: Record<string, unknown>,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'X-API-Key': this.config.apiKey,
      'X-API-Version': this.config.apiVersion,
      'User-Agent': this.config.userAgent,
      Accept: 'application/json',
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    // Merge custom headers (custom headers take precedence)
    for (const [key, value] of Object.entries(this.config.headers)) {
      headers[key] = value;
    }

    return headers;
  }

  private async executeWithRetry(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) {
        await this.sleep(this.retryDelayMs(attempt));
      }

      try {
        const response = await this.transport(url, init);

        // Only retry on 5xx (server errors)
        if (response.status >= 500 && attempt < this.config.maxRetries) {
          lastError = new ServerError(
            `Server error (${response.status})`,
            '',
            null,
            response.status,
          );
          continue;
        }

        return response;
      } catch (error) {
        // Network-level errors (DNS, timeout, connection refused)
        if (error instanceof XidentError) {
          throw error;
        }

        const message =
          error instanceof Error ? error.message : 'Unknown network error';
        lastError = new NetworkError(message, error);

        if (attempt >= this.config.maxRetries) {
          throw lastError;
        }
      }
    }

    throw lastError ?? new NetworkError('Request failed after retries');
  }

  private parseEnvelope(text: string): ApiEnvelope {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      return {
        success: Boolean(parsed['success']),
        data: (parsed['data'] as Record<string, unknown>) ?? undefined,
        error: (parsed['error'] as { code: string; message: string }) ?? undefined,
        meta: (parsed['meta'] as ApiEnvelope['meta']) ?? undefined,
      };
    } catch {
      return {
        success: false,
        error: { code: 'PARSE_ERROR', message: 'Failed to parse API response' },
        meta: undefined,
        data: undefined,
      };
    }
  }

  private throwError(
    envelope: ApiEnvelope,
    status: number,
    headers: Headers,
  ): never {
    const message = envelope.error?.message ?? 'Unknown error';
    const errorCode = envelope.error?.code ?? '';
    const requestId = envelope.meta?.request_id ?? null;

    switch (true) {
      case status === 401 || status === 403:
        throw new AuthenticationError(message, errorCode, requestId, status);
      case status === 404:
        throw new NotFoundError(message, errorCode, requestId, status);
      case status === 429: {
        const retryAfterHeader = headers.get('retry-after');
        const retryAfter = retryAfterHeader ? parseInt(retryAfterHeader, 10) : null;
        throw new RateLimitError(
          message,
          errorCode,
          requestId,
          status,
          Number.isNaN(retryAfter) ? null : retryAfter,
        );
      }
      case status >= 500:
        throw new ServerError(message, errorCode, requestId, status);
      default:
        throw new ValidationError(message, errorCode, requestId, status);
    }
  }

  /** Exponential backoff: 1000ms, 2000ms, 4000ms + jitter */
  private retryDelayMs(attempt: number): number {
    const base = 1000 * Math.pow(2, attempt - 1);
    const jitter = Math.random() * 200;
    return base + jitter;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
