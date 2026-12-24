import { createStallGuard } from '../main/ai/loop-guards';

function makeStep(outputs: Array<{ isError?: boolean; output?: unknown }>) {
  return {
    toolResults: outputs,
  } as any;
}

describe('createStallGuard', () => {
  it('does not trigger before threshold is reached', () => {
    const guard = createStallGuard({ maxConsecutiveFailures: 3 });
    expect(
      guard({
        steps: [
          makeStep([{ output: { success: false, error: 'bad' } }]),
          makeStep([{ output: { success: false, error: 'bad' } }]),
        ],
      }),
    ).toBe(false);
  });

  it('triggers after consecutive all-failing steps reach threshold', () => {
    const guard = createStallGuard({ maxConsecutiveFailures: 3 });
    expect(
      guard({
        steps: [
          makeStep([{ output: { success: true } }]),
          makeStep([{ output: { success: false } }]),
          makeStep([{ isError: true }]),
          makeStep([{ output: { ok: false } }]),
        ],
      }),
    ).toBe(true);
  });

  it('resets streak when any tool call in a step succeeds', () => {
    const guard = createStallGuard({ maxConsecutiveFailures: 3 });
    expect(
      guard({
        steps: [
          makeStep([{ output: { success: false } }]),
          makeStep([{ output: { success: false } }]),
          makeStep([{ output: { success: false } }, { output: { success: true } }]),
          makeStep([{ output: { success: false } }]),
          makeStep([{ output: { success: false } }]),
        ],
      }),
    ).toBe(false);
  });

  it('ignores steps with no tool results', () => {
    const guard = createStallGuard({ maxConsecutiveFailures: 2 });
    expect(
      guard({
        steps: [makeStep([{ output: { success: false } }]), makeStep([])],
      }),
    ).toBe(false);
  });
});
