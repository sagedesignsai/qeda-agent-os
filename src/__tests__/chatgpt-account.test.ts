import { getChatGPTStatus } from '../main/ai/chatgpt-account';

describe('ChatGPT account status', () => {
  it('keeps identity sign-in separate from plan-use consent and exposes no tokens', () => {
    const status = getChatGPTStatus({
      activeProvider: 'chatgpt',
      activeModel: 'codex-mini',
      providers: {},
      chatgptActiveAccountId: 'oaiapp_first',
      chatgptAccounts: [
        {
          clientId: 'oaiapp_first',
          label: 'person@example.com · first',
          subject: 'verified-subject',
          email: 'person@example.com',
          emailVerified: true,
          scopes: 'openid profile email',
          accessToken: 'access-secret',
          refreshToken: 'refresh-secret',
          idToken: 'identity-secret',
          expiresAt: Date.now() + 60_000,
        },
        {
          clientId: 'oaiapp_second',
          label: 'person@example.com · second',
          subject: 'another-subject',
          email: 'person@example.com',
          emailVerified: true,
          scopes: 'openid profile email chatgpt.tokens.use.direct',
          accessToken: 'another-access-secret',
          expiresAt: Date.now() + 60_000,
        },
      ],
    });

    expect(status.accounts).toEqual([
      {
        id: 'oaiapp_first',
        label: 'person@example.com · first',
        signedIn: true,
        planUsageEnabled: false,
        expiresAt: expect.any(Number),
      },
      {
        id: 'oaiapp_second',
        label: 'person@example.com · second',
        signedIn: true,
        planUsageEnabled: true,
        expiresAt: expect.any(Number),
      },
    ]);
    expect(status.activeAccountId).toBe('oaiapp_first');
    expect(status.planWelcomeSeen).toBe(false);
    expect(JSON.stringify(status)).not.toMatch(
      /access-secret|refresh-secret|identity-secret/,
    );
  });
});