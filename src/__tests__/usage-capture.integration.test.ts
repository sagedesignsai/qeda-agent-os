/**
 * __tests__/usage-capture.integration.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Integration tests for usage capture: stream result → database → query retrieval.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { captureUsage, normalizeUsage, type RawUsage } from '../main/ai/usage-capture';
import { recordTokenUsage, getSessionSpend } from '../main/db/token-usage';

describe('Usage Capture Integration', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    
    // Initialize schema
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT,
        createdAt INTEGER,
        projectId TEXT
      );

      CREATE TABLE IF NOT EXISTS token_usage (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        turn_number INTEGER NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cache_created_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        estimated_cost REAL NOT NULL DEFAULT 0,
        agent_name TEXT,
        parent_agent_id TEXT,
        tool_name TEXT,
        created_at INTEGER NOT NULL DEFAULT (unixepoch())
      );

      CREATE TABLE IF NOT EXISTS model_context_windows (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        context_window_size INTEGER NOT NULL DEFAULT 0,
        input_price REAL NOT NULL DEFAULT 0,
        output_price REAL NOT NULL DEFAULT 0,
        cache_read_price REAL,
        cache_create_price REAL,
        last_updated INTEGER NOT NULL DEFAULT (unixepoch()),
        UNIQUE (provider, model)
      );

      CREATE TABLE IF NOT EXISTS session_budget_history (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        checkpoint_at INTEGER NOT NULL,
        cumulative_tokens INTEGER NOT NULL DEFAULT 0,
        cumulative_cost REAL NOT NULL DEFAULT 0,
        agent_distribution TEXT
      );
    `);

    // Create a test session
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
      'test-session-123',
      'Test Session',
      Date.now(),
      null
    );

    // Insert pricing
    db.prepare(`
      INSERT INTO model_context_windows
      (id, provider, model, input_price, output_price, cache_read_price, cache_create_price, last_updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('openai-mini', 'openai', 'gpt-4o-mini', 0.15, 0.6, null, null, Date.now());

    db.prepare(`
      INSERT INTO model_context_windows
      (id, provider, model, input_price, output_price, cache_read_price, cache_create_price, last_updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('anthropic-sonnet', 'anthropic', 'claude-sonnet-4-6', 3, 15, 0.3, 0.75, Date.now());
  });

  afterEach(() => {
    db.close();
  });

  describe('Stream → Database Flow', () => {
    it('should capture usage from OpenAI stream result', () => {
      const rawUsage: RawUsage = {
        inputTokens: 1000,
        outputTokens: 500,
      };

      const record = captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 1,
        provider: 'openai',
        model: 'gpt-4o-mini',
        usage: rawUsage,
        agentName: 'chat',
      });

      expect(record).toBeDefined();
      expect(record?.inputTokens).toBe(1000);
      expect(record?.outputTokens).toBe(500);
      expect(record?.provider).toBe('openai');
      expect(record?.model).toBe('gpt-4o-mini');
      expect(record?.agentName).toBe('chat');
      expect(record?.estimatedCost).toBeGreaterThan(0);
    });

    it('should normalize Anthropic cache tokens during capture', () => {
      const rawUsage: RawUsage = {
        inputTokens: 1200,
        outputTokens: 100,
        cacheCreationInputTokens: 500,
        cacheReadInputTokens: 100,
      };

      const record = captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 2,
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        usage: rawUsage,
        agentName: 'chat',
      });

      expect(record).toBeDefined();
      // Should have separated cache tokens
      expect(record?.inputTokens).toBe(600); // 1200 - 500 - 100
      expect(record?.cacheCreatedTokens).toBe(500);
      expect(record?.cacheReadTokens).toBe(100);
      expect(record?.outputTokens).toBe(100);
    });

    it('should persist multiple turns to database', () => {
      // Turn 1
      captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 1,
        provider: 'openai',
        model: 'gpt-4o-mini',
        usage: { inputTokens: 500, outputTokens: 250 },
        agentName: 'chat',
      });

      // Turn 2
      captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 2,
        provider: 'openai',
        model: 'gpt-4o-mini',
        usage: { inputTokens: 400, outputTokens: 300 },
        agentName: 'chat',
      });

      // Query back
      const rows = db.prepare(
        'SELECT COUNT(*) as count FROM token_usage WHERE session_id = ?'
      ).get('test-session-123') as { count: number };

      expect(rows.count).toBe(2);
    });

    it('should attach tool names when provided', () => {
      captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 1,
        provider: 'openai',
        model: 'gpt-4o-mini',
        usage: { inputTokens: 100, outputTokens: 50 },
        agentName: 'chat',
        toolName: 'webSearch',
      });

      const row = db.prepare(
        'SELECT tool_name FROM token_usage WHERE session_id = ? LIMIT 1'
      ).get('test-session-123') as { tool_name: string | null };

      expect(row.tool_name).toBe('webSearch');
    });
  });

  describe('Query and Aggregation', () => {
    beforeEach(() => {
      // Insert multiple turns
      for (let i = 1; i <= 3; i++) {
        captureUsage(db, {
          sessionId: 'test-session-123',
          turnNumber: i,
          provider: 'openai',
          model: 'gpt-4o-mini',
          usage: {
            inputTokens: 500 * i,
            outputTokens: 100 * i,
          },
          agentName: 'chat',
        });
      }
    });

    it('should retrieve session spend', () => {
      const spend = getSessionSpend(db, 'test-session-123');

      expect(spend).toBeDefined();
      expect(spend.cumulativeTokens).toBe(3600); // (500+1000+1500) + (100+200+300)
      expect(spend.cumulativeCost).toBeGreaterThan(0);
      expect(spend?.turnCount).toBe(3);
    });

    it('should calculate correct cost aggregation', () => {
      const spend = getSessionSpend(db, 'test-session-123');

      // Turn 1: 600 tokens
      // Turn 2: 1200 tokens
      // Turn 3: 1800 tokens
      // Total: 3600 tokens
      expect(spend.cumulativeTokens).toBe(3600);

      // Cost: (500+1000+1500)/1M * 0.15 + (100+200+300)/1M * 0.6
      // = (3000/1M * 0.15) + (600/1M * 0.6)
      // = 0.00045 + 0.00036
      // = 0.00081
      expect(spend.cumulativeCost).toBeCloseTo(0.00081, 6);
    });
  });

  describe('Error Handling', () => {
    it('should handle missing usage gracefully', () => {
      const record = captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 1,
        provider: 'openai',
        model: 'gpt-4o-mini',
        // No usage provided
        agentName: 'chat',
      });

      expect(record).toBeUndefined();
    });

    it('should not break chat on capture failure', () => {
      // Try to capture to a non-existent session
      const record = captureUsage(db, {
        sessionId: 'non-existent-session',
        turnNumber: 1,
        provider: 'openai',
        model: 'gpt-4o-mini',
        usage: { inputTokens: 100, outputTokens: 50 },
        agentName: 'chat',
      });

      // Should fail gracefully, not throw
      expect(record).toBeUndefined();
    });

    it('should handle invalid pricing gracefully', () => {
      // Model not in pricing table
      const record = captureUsage(db, {
        sessionId: 'test-session-123',
        turnNumber: 1,
        provider: 'unknown-provider',
        model: 'unknown-model',
        usage: { inputTokens: 100, outputTokens: 50 },
        agentName: 'chat',
      });

      // Should still record (with fallback pricing)
      expect(record).toBeDefined();
    });
  });
});
