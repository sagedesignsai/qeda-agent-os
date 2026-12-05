import type { ChatGPTAccountSettings } from './settings';

const RESOURCE = 'https://api.openai.com/v1';
const DYNAMIC_CLIENT_ID = 'dynamic_agent_client';
const APP_NAME = 'Qeda';
const REQUESTED_SCOPES =
  'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';

export function buildChatGPTAuthorizationUrl(options: {
  authorizationEndpoint: string;
  redirectUri: string;
  state: string;
  nonce: string;
  challenge: string;
  hostId: string;
  requestPlanConsent?: boolean;
  account?: ChatGPTAccountSettings;
}): string {
  const isNewRegistration = !options.account;
  const params = new URLSearchParams({
    client_id: options.account?.clientId ?? DYNAMIC_CLIENT_ID,
    response_type: 'code',
    redirect_uri: options.redirectUri,
    scope: REQUESTED_SCOPES,
    resource: RESOURCE,
    state: options.state,
    nonce: options.nonce,
    code_challenge_method: 'S256',
    code_challenge: options.challenge,
    ext_agent_host_id: options.hostId,
  });
  if (isNewRegistration) params.set('agent_name_hint', APP_NAME);
  else {
    if (options.account?.idToken) {
      params.set('id_token_hint', options.account.idToken);
    }
    if (options.account?.email) params.set('login_hint', options.account.email);
  }
  if (options.requestPlanConsent) params.set('prompt', 'consent');
  return `${options.authorizationEndpoint}?${params.toString()}`;
}