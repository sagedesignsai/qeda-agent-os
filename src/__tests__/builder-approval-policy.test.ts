import { createBuilderApprovalPolicy } from '@/main/tools/policies/model-builder';

describe('Model Builder approval policy', () => {
  const policy = createBuilderApprovalPolicy();

  it('requires approval for live Python', () => {
    expect(policy({ toolCall: { toolName: 'builder.live.execute' } })).toBe(
      'user-approval',
    );
  });

  it('allows read-only and reversible first-party tools', () => {
    expect(policy({ toolCall: { toolName: 'builder.live.inspect' } })).toBe(
      'not-applicable',
    );
    expect(policy({ toolCall: { toolName: 'builder.live.launch' } })).toBe(
      'not-applicable',
    );
    expect(
      policy({ toolCall: { toolName: 'builder.architect.preview' } }),
    ).toBe('not-applicable');
    expect(policy({ toolCall: { toolName: 'builder.package.finalize' } })).toBe(
      'not-applicable',
    );
  });

  it('allows read-only Blender MCP helpers but gates paid generation', () => {
    expect(
      policy({
        toolCall: { toolName: 'mcp_blender_look', dynamic: true },
      }),
    ).toBe('not-applicable');
    expect(
      policy({
        toolCall: { toolName: 'mcp_blender_search_assets', dynamic: true },
      }),
    ).toBe('not-applicable');
    expect(
      policy({
        toolCall: { toolName: 'mcp_blender_generate_3d', dynamic: true },
      }),
    ).toBe('user-approval');
  });

  it('fails closed for an unclassified static tool', () => {
    const decision = policy({ toolCall: { toolName: 'mysteryBuilderTool' } });
    expect(typeof decision).toBe('object');
    if (typeof decision === 'object') {
      expect(decision.type).toBe('denied');
    }
  });
});
