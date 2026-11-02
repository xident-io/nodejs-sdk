import { HttpClient } from '../http-client.js';
import { BlacklistList } from '../responses/blacklist-list.js';

/** Parameters for listing blacklist entries. */
export interface BlacklistListParams {
  /** Page number (1-based). Defaults to 1. */
  page?: number;
  /** Items per page (1–100). Defaults to 20. */
  per_page?: number;
}

/** Parameters for {@link Blacklist.addBySession}. */
export interface BlacklistAddBySessionParams {
  /**
   * Token of one of YOUR terminal DOCUMENT verification sessions (max 100
   * chars). Works for as long as your data retention setting keeps the
   * session's face embedding (0, 30, 90, 180 or 365 days, default 365,
   * set in the dashboard); after that it is permanently deleted.
   *
   * A browser-only (Path A) session is rejected with
   * `SESSION_HAS_NO_FACE_DATA`; one past retention with
   * `SESSION_FACE_DATA_EXPIRED`.
   */
  session_token: string;
  /** Why this face is being blacklisted (max 500 chars). */
  reason: string;
}

/** Parameters for {@link Blacklist.addByImage}. */
export interface BlacklistAddByImageParams {
  /**
   * Base64-encoded face image (max ~10 MB of base64, ≈7.5 MB decoded — the
   * same ceiling as the document upload path).
   */
  image: string;
  /** Why this face is being blacklisted (max 500 chars). */
  reason: string;
}

/** Result of {@link Blacklist.addBySession} and {@link Blacklist.addByImage}. */
export interface BlacklistAddResult {
  /**
   * Always `"processing"` — the embedding is extracted asynchronously, and
   * the entry appears in {@link Blacklist.list} once processed.
   */
  status: string;
}

/** Result of {@link Blacklist.remove}. */
export interface BlacklistRemoveResult {
  /** Human-readable confirmation message. */
  message: string;
}

/**
 * Blacklist resource — your tenant's face deny list.
 *
 * A blacklisted face fails any future verification with reason
 * `blacklist_match`. Entries are added by SESSION or IMAGE only — embeddings
 * are derived server-side and never leave the server.
 */
export class Blacklist {
  constructor(private readonly http: HttpClient) {}

  /**
   * List your active blacklist entries, newest first, paginated.
   *
   * Additions are asynchronous — a just-added face appears here once its
   * embedding has been processed.
   */
  async list(params: BlacklistListParams = {}): Promise<BlacklistList> {
    const query: Record<string, string | number> = {};
    if (params.page !== undefined) {
      query['page'] = params.page;
    }
    if (params.per_page !== undefined) {
      query['per_page'] = params.per_page;
    }
    const response = await this.http.get('/blacklist', query);
    return BlacklistList.fromEnvelope(
      response.data,
      response.meta?.pagination,
    );
  }

  /**
   * Blacklist the person from one of your verification sessions.
   *
   * The server derives the face from the session and blacklists it — you
   * never handle the image. The session must be terminal (a still-running
   * session is rejected with a 409 `ValidationError`) and must be a DOCUMENT
   * verification; blacklisting works while your data retention setting
   * keeps its face embedding (at most 12 months). Async — the
   * entry appears in {@link list} once processed.
   */
  async addBySession(
    params: BlacklistAddBySessionParams,
  ): Promise<BlacklistAddResult> {
    if (!params.session_token) {
      throw new Error('session_token cannot be empty');
    }
    if (!params.reason) {
      throw new Error('reason cannot be empty');
    }
    const response = await this.http.post(
      '/blacklist/session',
      params as unknown as Record<string, unknown>,
    );
    return { status: String(response.data?.['status'] ?? '') };
  }

  /**
   * Blacklist the face in an image you supply.
   *
   * The face embedding is extracted server-side. Async — the entry appears
   * in {@link list} once processed.
   */
  async addByImage(
    params: BlacklistAddByImageParams,
  ): Promise<BlacklistAddResult> {
    if (!params.image) {
      throw new Error('image cannot be empty');
    }
    if (!params.reason) {
      throw new Error('reason cannot be empty');
    }
    const response = await this.http.post(
      '/blacklist/image',
      params as unknown as Record<string, unknown>,
    );
    return { status: String(response.data?.['status'] ?? '') };
  }

  /**
   * Remove (deactivate) a blacklist entry — an un-ban.
   *
   * The audit record survives server-side; retention hard-deletes the
   * deactivated biometric data later.
   */
  async remove(id: number): Promise<BlacklistRemoveResult> {
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Blacklist entry ID must be a positive integer');
    }
    const response = await this.http.delete(`/blacklist/${id}`);
    return { message: String(response.data?.['message'] ?? '') };
  }
}
