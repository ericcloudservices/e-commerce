import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import { COGNITO_AUTHORITY, COGNITO_CLIENT_ID } from "./config";

let manager: UserManager | null = null;

// Created on first use in the browser, never while the site is being built.
// Cognito's hosted sign-in, authorization code flow with PKCE (no client secret anywhere).
export function getUserManager(): UserManager {
  if (!manager) {
    manager = new UserManager({
      authority: COGNITO_AUTHORITY,
      client_id: COGNITO_CLIENT_ID,
      redirect_uri: `${window.location.origin}/callback`,
      post_logout_redirect_uri: `${window.location.origin}/`,
      response_type: "code",
      scope: "openid email", // the API needs the email claim
      automaticSilentRenew: true,
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    });
  }
  return manager;
}
