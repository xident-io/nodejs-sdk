import { describe, it, expect } from 'vitest';
import {
  XidentError,
  AuthenticationError,
  ValidationError,
  NotFoundError,
  RateLimitError,
  ServerError,
  NetworkError,
} from '../src/errors/index.js';

describe('Errors', () => {
  describe('XidentError', () => {
    it('should create with all properties', () => {
      const err = new XidentError('test message', 'TEST_CODE', 'req_123', 400);
      expect(err.message).toBe('test message');
      expect(err.errorCode).toBe('TEST_CODE');
      expect(err.requestId).toBe('req_123');
      expect(err.httpStatus).toBe(400);
      expect(err.name).toBe('XidentError');
    });

    it('should create with defaults', () => {
      const err = new XidentError('test');
      expect(err.errorCode).toBe('');
      expect(err.requestId).toBeNull();
      expect(err.httpStatus).toBe(0);
    });

    it('should be an instance of Error', () => {
      const err = new XidentError('test');
      expect(err).toBeInstanceOf(Error);
    });
  });

  describe('AuthenticationError', () => {
    it('should extend XidentError', () => {
      const err = new AuthenticationError('Unauthorized', 'UNAUTHORIZED', null, 401);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(AuthenticationError);
      expect(err.name).toBe('AuthenticationError');
      expect(err.httpStatus).toBe(401);
    });
  });

  describe('ValidationError', () => {
    it('should extend XidentError', () => {
      const err = new ValidationError('Bad request', 'INVALID_REQUEST', null, 400);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.name).toBe('ValidationError');
      expect(err.httpStatus).toBe(400);
    });
  });

  describe('NotFoundError', () => {
    it('should extend XidentError', () => {
      const err = new NotFoundError('Not found', 'NOT_FOUND', null, 404);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(NotFoundError);
      expect(err.name).toBe('NotFoundError');
      expect(err.httpStatus).toBe(404);
    });
  });

  describe('RateLimitError', () => {
    it('should extend XidentError with retryAfter', () => {
      const err = new RateLimitError('Too many requests', 'RATE_LIMITED', 'req_1', 429, 30);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(RateLimitError);
      expect(err.name).toBe('RateLimitError');
      expect(err.httpStatus).toBe(429);
      expect(err.retryAfter).toBe(30);
    });

    it('should handle null retryAfter', () => {
      const err = new RateLimitError('Too many requests', 'RATE_LIMITED', null, 429, null);
      expect(err.retryAfter).toBeNull();
    });

    it('should default retryAfter to null', () => {
      const err = new RateLimitError('Too many requests');
      expect(err.retryAfter).toBeNull();
    });
  });

  describe('ServerError', () => {
    it('should extend XidentError', () => {
      const err = new ServerError('Internal error', 'INTERNAL_ERROR', 'req_1', 500);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(ServerError);
      expect(err.name).toBe('ServerError');
      expect(err.httpStatus).toBe(500);
    });
  });

  describe('NetworkError', () => {
    it('should extend XidentError with network defaults', () => {
      const cause = new TypeError('fetch failed');
      const err = new NetworkError('Connection refused', cause);
      expect(err).toBeInstanceOf(XidentError);
      expect(err).toBeInstanceOf(NetworkError);
      expect(err.name).toBe('NetworkError');
      expect(err.errorCode).toBe('NETWORK_ERROR');
      expect(err.httpStatus).toBe(0);
      expect(err.requestId).toBeNull();
      expect(err.cause).toBe(cause);
    });

    it('should work without a cause', () => {
      const err = new NetworkError('Timeout');
      expect(err.cause).toBeUndefined();
    });
  });

  describe('instanceof chain', () => {
    it('all errors should be catchable as XidentError', () => {
      const errors = [
        new AuthenticationError('a'),
        new ValidationError('b'),
        new NotFoundError('c'),
        new RateLimitError('d'),
        new ServerError('e'),
        new NetworkError('f'),
      ];

      for (const err of errors) {
        expect(err).toBeInstanceOf(XidentError);
        expect(err).toBeInstanceOf(Error);
      }
    });
  });
});
