/** Pagination metadata for list endpoints (from the envelope's `meta.pagination`). */
export interface PaginationMeta {
  /** Current page (1-based). */
  page: number;
  /** Items per page. */
  perPage: number;
  /** Total number of items across all pages. */
  total: number;
  /** Total number of pages. */
  totalPages: number;
}

/**
 * One face blacklist entry.
 *
 * Face embeddings NEVER leave the server — an entry only exposes its
 * bookkeeping fields.
 */
export class BlacklistEntry {
  /** Entry ID — pass to {@link Blacklist.remove} to deactivate it. */
  readonly id: number;
  /** The reason you supplied when adding the entry. */
  readonly reason: string;
  /** How the entry was created (e.g. `"session"`, `"image"`). */
  readonly source: string;
  /** Internal ID of the verification session the face came from, if any. */
  readonly sessionId: number | null;
  /** When the entry was created (RFC 3339). */
  readonly createdAt: string;

  private constructor(data: {
    id: number;
    reason: string;
    source: string;
    sessionId: number | null;
    createdAt: string;
  }) {
    this.id = data.id;
    this.reason = data.reason;
    this.source = data.source;
    this.sessionId = data.sessionId;
    this.createdAt = data.createdAt;
  }

  static fromObject(data: Record<string, unknown>): BlacklistEntry {
    return new BlacklistEntry({
      id: Number(data['id'] ?? 0),
      reason: String(data['reason'] ?? ''),
      source: String(data['source'] ?? ''),
      sessionId: data['session_id'] != null ? Number(data['session_id']) : null,
      createdAt: String(data['created_at'] ?? ''),
    });
  }
}

/**
 * One page of blacklist entries — the response of `GET /verify/v1/blacklist`.
 */
export class BlacklistList {
  /** The entries on this page. */
  readonly entries: readonly BlacklistEntry[];
  /** Pagination metadata. */
  readonly pagination: PaginationMeta;

  private constructor(entries: BlacklistEntry[], pagination: PaginationMeta) {
    this.entries = entries;
    this.pagination = pagination;
  }

  static fromEnvelope(
    data: unknown,
    pagination?: {
      page?: number;
      per_page?: number;
      total?: number;
      total_pages?: number;
    },
  ): BlacklistList {
    const rows = Array.isArray(data)
      ? (data as Record<string, unknown>[])
      : [];
    return new BlacklistList(
      rows.map((row) => BlacklistEntry.fromObject(row)),
      {
        page: Number(pagination?.page ?? 1),
        perPage: Number(pagination?.per_page ?? rows.length),
        total: Number(pagination?.total ?? rows.length),
        totalPages: Number(pagination?.total_pages ?? 1),
      },
    );
  }
}
