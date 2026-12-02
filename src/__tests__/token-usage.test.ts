/**
 * __tests__/token-usage.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Unit tests for token usage tracking, cost calculation, and Anthropic cache
 * token normalization.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { 
  calculateCost, 
  getPricing, 
  HARDCODED_PRICING 
} from '../main/db/token-usage';
import { 
  normalizeUsage, 
  type RawUsage, 
  type NormalizedUsage 
} from '../main/ai/usage-capture';

describe('Token Usage Tracking', () => {
  let db: Database.Database;

  beforeEach(() => {
    // Create in-memory database for testing
    db = new Database(':memory:');
    
    // Initialize schema
    db.exec(`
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
    `);

    // Insert test pricing
    const stmt = db.prepare(`
      INSERT INTO model_context_windows
      (id, provider, model, input_price, output_price, cache_read_price, cache_create_price, last_updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run('openai-mini', 'openai', 'gpt-4o-mini', 0.15, 0.6, null, null, Date.now());
    stmt.run('anthropic-sonnet', 'anthropic', 'claude-sonnet-4-6', 3, 15, 0.3, 0.75, Date.now());
  });

  afterEach(() => {
    db.close();
  });

  describe('Cost Calculation', () => {
    it('should calculate OpenAI costs correctly', () => {
      const usage = {
        inputTokens: 1000,
        outputTokens: 500,
        cacheCreatedTokens: 0,
        cacheReadTokens: 0,
      };

      const cost = calculateCost(usage, {
        provider: 'openai',
        model: 'gpt-4o-mini',
        inputPrice: 0.15,
        outputPrice: 0.6,
        lastUpdated: Date.now(),
      });

      // (1000 / 1M) * 0.15 + (500 / 1M) * 0.6 = 0.00015 + 0.0003 = 0.00045
      expect(cost).toBeCloseTo(0.00045, 6);
    });

    it('should calculate Anthropic costs with cache', () => {
      const usage = {
        inputTokens: 600, // regular input after cache separation
        outputTokens: 100,
        cacheCreatedTokens: 500,
        cacheReadTokens: 100,
      };

      const cost = calculateCost(usage, {
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        inputPrice: 3,
        outputPrice: 15,
        cacheReadPrice: 0.3,
        cacheCreatePrice: 0.75,
        lastUpdated: Date.now(),
      });

      // Input: (600 / 1M) * 3 = 0.0018
      // Output: (100 / 1M) * 15 = 0.0015
      // Cache read: (100 / 1M) * 0.3 = 0.00003
      // Cache create: (500 / 1M) * 0.75 = 0.000375
      // Total: 0.0018 + 0.0015 + 0.00003 + 0.000375 = 0.003705
      expect(cost).toBeCloseTo(0.003705, 6);
    });

    it('should use default cache prices when not specified', () => {
      const usage = {
        inputTokens: 400,
        outputTokens: 100,
        cacheCreatedTokens: 500,
        cacheReadTokens: 100,
      };

      const cost = calculateCost(usage, {
        provider: 'openai',
        model: 'gpt-4o-mini',
        inputPrice: 2.5,
        outputPrice: 10,
        lastUpdated: Date.now(),
        // No cacheReadPrice or cacheCreatePrice — should use defaults
      });

      // Input: (400 / 1M) * 2.5 = 0.001
      // Output: (100 / 1M) * 10 = 0.001
      // Cache read: (100 / 1M) * (2.5 * 0.1) = 0.000025
      // Cache create: (500 / 1M) * (2.5 * 0.25) = 0.0003125
      // Total: 0.001 + 0.001 + 0.000025 + 0.0003125 = 0.0023375
      expect(cost).toBeCloseTo(0.0023375, 6);
    });
  });

  describe('Anthropic Cache Token Normalization', () => {
    it('should normalize raw Anthropic usage correctly', () => {
      const rawUsage: RawUsage = {
        inputTokens: 1200, // includes all input + cache
        outputTokens: 100,
        cacheCreationInputTokens: 500,
        cacheReadInputTokens: 100,
      };

      const normalized = normalizeUsage(rawUsage, 'anthropic');

      expect(normalized).toEqual({
        inputTokens: 600, // 1200 - 500 - 100
        outputTokens: 100,
        cacheCreatedTokens: 500,
        cacheReadTokens: 100,
      });
    });

    it('should handle OpenAI usage without cache tokens', () => {
      const rawUsage: RawUsage = {
        inputTokens: 1000,
        outputTokens: 500,
      };

      const normalized = normalizeUsage(rawUsage, 'openai');

      expect(normalized).toEqual({
        inputTokens: 1000,
        outputTokens: 500,
        cacheCreatedTokens: 0,
        cacheReadTokens: 0,
      });
    });

    it('should handle undefined usage gracefully', () => {
      const rawUsage: RawUsage = {};

      const normalized = normalizeUsage(rawUsage);

      expect(normalized).toEqual({
        inputTokens: 0,
        outputTokens: 0,
        cacheCreatedTokens: 0,
        cacheReadTokens: 0,
      });
    });

    it('should not produce negative token counts', () => {
      const rawUsage: RawUsage = {
        inputTokens: 100, // less than cache reads + creates
        cacheCreationInputTokens: 50,
        cacheReadInputTokens: 60,
      };

      const normalized = normalizeUsage(rawUsage);

      // Should clamp to 0, not negative
      expect(normalized.inputTokens).toBe(0);
      expect(normalized.outputTokens).toBe(0);
      expect(normalized.cacheCreatedTokens).toBe(50);
      expect(normalized.cacheReadTokens).toBe(60);
    });
  });

  describe('Pricing Retrieval', () => {
    it('should retrieve pricing from database', () => {
      const pricing = getPricing(db, 'openai', 'gpt-4o-mini');
      expect(pricing.inputPrice).toBe(0.15);
      expect(pricing.outputPrice).toBe(0.6);
    });

    it('should fall back to hardcoded pricing', () => {
      const pricing = getPricing(db, 'groq', 'openai/gpt-oss-120b');
      // Groq free tier
      expect(pricing.inputPrice).toBe(0);
      expect(pricing.outputPrice).toBe(0);
    });

    it('should handle unknown models gracefully', () => {
      const pricing = getPricing(db, 'unknown-provider', 'unknown-model');
      expect(pricing.inputPrice).toBeGreaterThanOrEqual(0);
      expect(pricing.outputPrice).toBeGreaterThanOrEqual(0);
    });

    it('should include cache prices when available', () => {
      const pricing = getPricing(db, 'anthropic', 'claude-sonnet-4-6');
      expect(pricing.cacheReadPrice).toBe(0.3);
      expect(pricing.cacheCreatePrice).toBe(0.75);
    });
  });

  describe('Total Token Calculation', () => {
    it('should sum all token types correctly', () => {
      const usage: NormalizedUsage = {
        inputTokens: 1000,
        outputTokens: 500,
        cacheCreatedTokens: 300,
        cacheReadTokens: 200,
      };

      const total =
        usage.inputTokens +
        usage.outputTokens +
        usage.cacheCreatedTokens +
        usage.cacheReadTokens;

      expect(total).toBe(2000);
    });

    it('should handle zero tokens', () => {
      const usage: NormalizedUsage = {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreatedTokens: 0,
        cacheReadTokens: 0,
      };

      const total =
        usage.inputTokens +
        usage.outputTokens +
        usage.cacheCreatedTokens +
        usage.cacheReadTokens;

      expect(total).toBe(0);
    });
  });

  describe('Hardcoded Pricing Reference', () => {
    it('should have pricing for major free-tier providers', () => {
      const groqPricing = HARDCODED_PRICING.find(
        (p) => p.provider === 'groq' && p.model === 'openai/gpt-oss-120b'
      );
      expect(groqPricing).toBeDefined();
      expect(groqPricing?.inputPrice).toBe(0); // Free tier
    });

    it('should have pricing for paid providers', () => {
      const openaiPricing = HARDCODED_PRICING.find(
        (p) => p.provider === 'openai' && p.model === 'gpt-4o'
      );
      expect(openaiPricing).toBeDefined();
      expect(openaiPricing?.inputPrice).toBeGreaterThan(0);
    });

    it('should have cache pricing for Anthropic', () => {
      const anthropicPricing = HARDCODED_PRICING.find(
        (p) => p.provider === 'anthropic'
      );
      expect(anthropicPricing).toBeDefined();
      expect(anthropicPricing?.cacheReadPrice).toBeDefined();
      expect(anthropicPricing?.cacheCreatePrice).toBeDefined();
    });
  });
});
