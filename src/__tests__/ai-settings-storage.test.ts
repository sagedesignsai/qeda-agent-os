import { saveSettings } from '../main/ai/settings';

describe('AI settings credential storage', () => {
  it('refuses to write credentials when OS secure storage is unavailable', () => {
    expect(() =>
      saveSettings({
        activeProvider: 'groq',
        activeModel: 'test-model',
        providers: { groq: { apiKey: 'secret-key' } },
      }),
    ).toThrow(/OS secure storage is unavailable/);
  });

  it('refuses to write ChatGPT OAuth tokens without OS secure storage', () => {
    expect(() =>
      saveSettings({
        activeProvider: 'chatgpt',
        activeModel: 'codex-mini',
        providers: {},
        chatgptAccounts: [
          {
            clientId: 'oaiapp_account',
            accessToken: 'access-secret',
            refreshToken: 'refresh-secret',
            idToken: 'identity-secret',
            scopes: 'chatgpt.tokens.use.direct offline_access',
          },
        ],
      }),
    ).toThrow(/OS secure storage is unavailable/);
  });
});
