/**
 * Mock HTTP transport for unit tests.
 *
 * Queue responses with queueResponse(), then pass mockTransport.fetch
 * as the transport function to Xident or HttpClient.
 * Records all requests for assertion.
 */

interface QueuedResponse {
  status: number;
  body: string;
  headers: Record<string, string>;
}

interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export class MockTransport {
  private responses: QueuedResponse[] = [];
  private _requests: RecordedRequest[] = [];

  /** Queue a raw response with a status code, body, and optional headers. */
  queueResponse(
    status: number,
    body: Record<string, unknown> | string,
    headers: Record<string, string> = {},
  ): this {
    const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
    this.responses.push({ status, body: bodyStr, headers });
    return this;
  }

  /** Queue a successful API response with the standard envelope. */
  queueSuccess(
    data: Record<string, unknown>,
    meta?: Record<string, unknown>,
  ): this {
    const envelope: Record<string, unknown> = { success: true, data };
    if (meta) envelope['meta'] = meta;
    return this.queueResponse(200, envelope);
  }

  /** Queue an error API response with the standard envelope. */
  queueError(status: number, code: string, message: string): this {
    return this.queueResponse(status, {
      success: false,
      error: { code, message },
      meta: { request_id: `req_test_${Date.now()}` },
    });
  }

  /** Get all recorded requests. */
  get requests(): readonly RecordedRequest[] {
    return this._requests;
  }

  /** Get the last recorded request, or null if none. */
  get lastRequest(): RecordedRequest | null {
    return this._requests[this._requests.length - 1] ?? null;
  }

  /** Get the request at a specific index. */
  getRequest(index: number): RecordedRequest | null {
    return this._requests[index] ?? null;
  }

  /** Get the total number of requests made. */
  get requestCount(): number {
    return this._requests.length;
  }

  /**
   * The fetch-compatible transport function.
   * Pass this to Xident or HttpClient as the transport option.
   */
  readonly fetch = async (url: string, init: RequestInit): Promise<Response> => {
    // Record the request
    const headers: Record<string, string> = {};
    if (init.headers) {
      const entries =
        init.headers instanceof Headers
          ? init.headers.entries()
          : Object.entries(init.headers as Record<string, string>);
      for (const [key, value] of entries) {
        headers[key] = value;
      }
    }

    this._requests.push({
      url,
      method: init.method ?? 'GET',
      headers,
      body: init.body ? String(init.body) : null,
    });

    // Return the next queued response
    const queued = this.responses.shift();
    if (!queued) {
      throw new Error('MockTransport: no more queued responses');
    }

    return new Response(queued.body, {
      status: queued.status,
      headers: queued.headers,
    });
  };
}
