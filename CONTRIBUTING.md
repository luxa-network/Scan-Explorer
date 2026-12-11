# Contributing to Scan Explorer

Thank you for contributing to open-source, zero-backend infrastructure for the **LUXA Network (`luxa-1`)** and the broader Cosmos ecosystem. We welcome contributions from frontend engineers, validator operators, RPC/LCD providers, and technical writers.

---

## Code of Conduct & Security

- **Conduct:** The [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md) applies throughout this repository and all LUXA community spaces. Report concerns privately to **conduct@luxaecosystem.xyz**.
- **Security:** Never open a public issue, pull request, or discussion for a suspected vulnerability. Report security issues privately through our security policy (`SECURITY.md`) or directly to the core maintainers.

---

## Ways to Contribute

### 1. Add a Blockchain (`chains.json`) — New Chains Only

- **Only non-existing blockchains are accepted.** Duplicate chains, validator-branded copies, or extra entries for an already-listed network will be rejected. For LUXA, keep a single `luxa-1` entry.
- **Follow the unified integration model:** every chain uses the exact same `Chain` and `Asset` schema (`src/types/chain.ts`) and standard card layout. Do not add custom visual overrides, promotional badges, or self-promotion to stand out — all networks are presented equally.
- `chains.json` supports one primary LCD (`lcd`) and RPC (`rpc`) endpoint per chain, plus optional ordered `lcdFallbacks` and `rpcFallbacks` arrays. The explorer tries these endpoints in order and remembers the last healthy endpoint for the current session.
- Place square, transparent PNG or SVG logos (`128x128` or `256x256`) inside `public/logos/<network-id>.png`.
- Set `"type"` accurately to `"mainnet"` or `"testnet"`.
- Ensure endpoints return valid `Access-Control-Allow-Origin` headers, as all queries execute directly from the user's browser.

### 2. Add Validator or RPC Provider Details (`public/contributors.json`)

- Add validator and community-provider details only to `public/contributors.json`; these entries do not create network cards.
- **Keep everyone equal (unified card model):** use only the four standard fields (`name`, `role`, `github`, and `contribution`). Describe your collaboration concisely (e.g., `LUXA-1 validator & public RPC/REST infrastructure`) **without raw URLs, promotional links, or custom formatting** — every contributor card uses the exact same unified layout and GitHub avatar.
- Do not add a separate `chains.json` entry for a provider. Public RPC/LCD endpoints for an existing chain can be proposed as fallback endpoints in `chains.json` if needed, while contributor recognition stays uniform in `public/contributors.json`.

### 3. TypeScript Migration & Code Modernization

- Help migrate remaining legacy `.js` / `.jsx` modules (`src/lib.js`, `src/keplr.jsx`, `src/pages.jsx`, `src/ui.jsx`) to strict `.ts` / `.tsx` using the shared types in `src/types/chain.ts`.
- Preserve `BigInt` precision when handling raw on-chain amounts (supporting both 6-decimal and 18-decimal chains) and use `fmtCompact` for summary UI cards.

### 4. Implement Roadmap Features

- **DeFi & Banking Hub:** Expand multi-chain Skip Go routing, portfolio analytics, and Keplr transaction UX.
- **CosmWasm Contracts:** Code ID browser, contract state/query explorer, and execution history.
- **Governance Improvements:** Expand proposal details, deposit information, vote breakdowns, and support for additional Cosmos SDK governance versions.
- **Internationalization (i18n):** Multi-language UI support (English, Arabic, French, Spanish, Russian, and Turkish), including RTL layout support where applicable.
- **Validator Analytics:** Voting-power history charts, uptime/missed-blocks tracking, and commission breakdown.

### 5. UI/UX Polish & Resilience

- Improve mobile responsiveness and layout consistency across high-decimal networks.
- Enhance timeout/error handling and fallback behavior when public LCD endpoints are degraded.
- Expand universal search parsing (`block height`, `64-char tx hash`, account addresses `luxa1...`, and operator addresses `luxavaloper1...`).

---

## Local Development Workflow

1. **Fork & Clone**

   ```bash
   git clone [https://github.com/](https://github.com/)<your-username>/luxa-explorer.git
   cd luxa-explorer
   npm install