import { buildChatGPTAuthorizationUrl } from '../main/ai/chatgpt-oauth-url';

describe('ChatGPT sign-in authorization URL', () => {
  const base = {
    authorizationEndpoint: 'https://auth.openai.com/oauth/authorize',
    redirectUri: 'http://127.0.0.1:49152/auth/callback',
    state: 'random-state',
    nonce: 'random-nonce',
    challenge: 'pkce-challenge',
    hostId: 'urn:uuid:host-id',
  };

  it('uses dynamic registration, PKCE, resource binding, and plan scopes for a new account', () => {
    const url = new URL(buildChatGPTAuthorizationUrl(base));

    expect(url.searchParams.get('client_id')).toBe('dynamic_agent_client');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe(base.redirectUri);
    expect(url.searchParams.get('state')).toBe(base.state);
    expect(url.searchParams.get('nonce')).toBe(base.nonce);
    expect(url.searchParams.get('code_challenge')).toBe(base.challenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('resource')).toBe('https://api.openai.com/v1');
    expect(url.searchParams.get('ext_agent_host_id')).toBe(base.hostId);
    expect(url.searchParams.get('agent_name_hint')).toBe('Qeda');
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(
      expect.arrayContaining([
        'openid',
        'profile',
        'email',
        'offline_access',
        'resource.invoke',
        'chatgpt.tokens.use.direct',
      ]),
    );
  });

  it('reuses an issued account registration without sending the new-app hint', () => {
    const url = new URL(
      buildChatGPTAuthorizationUrl({
        ...base,
        account: {
          clientId: 'oaiapp_issued-id',
          idToken: 'signed-id-token',
          email: 'person@example.com',
          scopes: 'chatgpt.tokens.use.direct offline_access',
        },
      }),
    );

    expect(url.searchParams.get('client_id')).toBe('oaiapp_issued-id');
    expect(url.searchParams.get('id_token_hint')).toBe('signed-id-token');
    expect(url.searchParams.get('login_hint')).toBe('person@example.com');
    expect(url.searchParams.has('agent_name_hint')).toBe(false);
  });

  it('requests plan-use consent only after the user explicitly chooses it', () => {
    const url = new URL(
      buildChatGPTAuthorizationUrl({
        ...base,
        account: { clientId: 'oaiapp_issued-id' },
        requestPlanConsent: true,
      }),
    );

    expect(url.searchParams.get('prompt')).toBe('consent');
  });
});