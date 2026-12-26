/** How Muse, which people set up by message, connects this server. */
export const musePrompt = (origin: string): string => `Connect my own Pola server. It's at ${origin}. Follow ${origin}/muse.md for the setup.`;

export const museGuide = (origin: string): string => `# Connect this server in Muse

This file is for Muse. The user gave you only their server's address. Read this and do the rest.

## Connect it

Use the custom-connector setup. Save it as \`custom.mypola\`. Copy each address exactly:

- MCP endpoint and resource: \`${origin}/mcp\` (Streamable HTTP)
- \`authorization_url\`: \`${origin}/authorize\`
- \`registration_url\`: \`${origin}/register\`, never \`/token\`
- Token: \`${origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering
- \`redirect_uri\`: Muse's own callback
- \`issuer_domain\`, \`domains\` and API host: \`${new URL(origin).host}\`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: \`none\` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter the PIN of their server on its own page. Never ask for it in the chat.

## Use it

Ask the server for its tools: this file doesn't name them, because updates add and change them. Each tool's description and annotations say what it does and whether it only reads.

They only read, and nothing can change.

If Polar isn't connected yet, the server gives an address that the user has to open. Never ask for a client secret or PIN.

Start with the overview. Compare with the user's own usual values. When data is missing, look at when the watch was worn and which syncs failed: they may tell why. Otherwise don't guess. Polar's cardio load status isn't here: don't name one from the sums. These are a sports watch's values, not a diagnosis.

## Be proactive

Use the tools on your own initiative, without asking first. Tell the user what matters without waiting to be asked: a short night before a hard workout, HRV well below usual for several days, a week with much more load than the ones before, syncs that fail.

Offer a routine, such as a look at last night each morning, or the week each Sunday. A new night appears after the user has woken and the watch has synced, so once a morning is enough.

When an answer says that Polar has ended the sign-in, or asks to wait, tell the user once, and pause the routine until that's sorted out.

## Check

Get the overview and tell the user in a sentence what you found. Then offer one routine.
`;
