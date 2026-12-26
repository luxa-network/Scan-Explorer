<img width="1337" height="619" alt="Scan Explorer" src="https://github.com/user-attachments/assets/49af71dc-8d61-47b6-9f42-cf46a5001737" />

<p align="center">
  <a href="https://scan.luxaecosystem.xyz"><img src="https://img.shields.io/badge/Live_Explorer-scan.luxaecosystem.xyz-10b981?style=for-the-badge" alt="Live Explorer" /></a>
  <a href="https://luxaecosystem.xyz"><img src="https://img.shields.io/badge/Ecosystem-LUXA_Network-38bdf8?style=for-the-badge" alt="LUXA Ecosystem" /></a>
  <a href="https://ldex.luxaecosystem.xyz"><img src="https://img.shields.io/badge/Trade-LDEX-6366f1?style=for-the-badge" alt="Trade on LDEX" /></a>
  <a href="https://chromewebstore.google.com/detail/spider-vault/jfhaclclifggggclkpeakpgddohpdbmm"><img src="https://img.shields.io/badge/Chrome-Spider_Vault_v2.0.1-f59e0b?style=for-the-badge" alt="Get Spider Vault on Chrome" /></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/spider_vault/"><img src="https://img.shields.io/badge/Firefox-Spider_Vault_v2.0.3-ff7139?style=for-the-badge" alt="Get Spider Vault on Firefox" /></a>
  <a href="https://github.com/luxaecosystem/Spider-Vault"><img src="https://img.shields.io/badge/Android-APK_v2.0.2-2ea8e6?style=for-the-badge" alt="Spider Vault Android Releases" /></a>
  <a href="https://discord.gg/d9sXkQ7g8a"><img src="https://img.shields.io/badge/Community-Discord-5865F2?style=for-the-badge" alt="LUXA Discord community" /></a>
  <a href="https://github.com/sponsors/luxaecosystem"><img src="https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?style=for-the-badge" alt="Sponsor LUXA Ecosystem" /></a>
</p>

# Scan Explorer

Open-source, zero-backend Cosmos SDK block explorer and DeFi interface for the **LUXA Network (`luxa-1`)** and the broader Cosmos ecosystem. The frontend is built with React, Vite, and React Router, with TypeScript interfaces and type-checking support. Scan Explorer reads directly from public LCD (REST) and RPC endpoints; no project-owned backend or indexer is required.

### Supported Networks (11 Mainnet & 5 Testnet)

- **Mainnet (`chains.json`):** LUXA (`luxa-1`), Osmosis (`osmosis-1`), Cosmos Hub (`cosmoshub-4`), Secret Network (`secret-4`), Celestia (`celestia`), Noble (`noble-1`), Akash Network (`akashnet-2`), Injective (`injective-1`), Neutron (`neutron-1`), Kava (`kava_2222-10`), and GenesisL1 (`genesis_29-2`).
- **Testnet (`chains.testnet.json`):** Cosmos Provider Testnet (`provider`), Osmosis Testnet (`osmo-test-5`), Celestia Mocha Testnet (`mocha-4`), Injective Testnet (`injective-888`), and Ethereum Sepolia (`11155111`).

## Key Features

- **Live Network Dashboard:** Chain metadata strip, live block height, average block time, active validators, total supply, bonded/not-bonded tokens (`K`/`M`/`B` compact formatting with full-precision tooltips), and real-time recent block stream.
- **Chain Inspection:** Browse blocks, transactions (messages, memos, gas, and error logs), validators, accounts, delegations, IBC channels, and CosmWasm contracts.
- **Dual URL Routing:** Uses `BrowserRouter` with `base: '/'` and automatic legacy hash-route bridging — both clean paths (`/luxa/tx/...`) and hash links (`/#/luxa/tx/...`) open seamlessly.
- **Cosmos DeFi & Banking Hub (`/:chain/defi`):** Search Cosmos assets and token logos, request live Skip Go swap quotes, set slippage, sign swaps with Keplr, send multiple denominations with memos, delegate to validators, claim staking rewards, and review portfolio balances.
- **Wallet Support:** Connect with **Spider Vault** (Chrome `v2.0.1`, Firefox `v2.0.3`, Edge `v2.0.0` In Review, Android `v2.0.2`), **Keplr**, or **Ledger** (USB & Bluetooth); suggest chains to Keplr, preview balances, and access account details.
- **Governance:** Browse and filter proposals, review vote tallies, and submit votes through Keplr where supported by the chain.
- **Developer Tooling:** TypeScript chain interfaces (`src/types/chain.ts`), a `tsc --noEmit` typecheck, and a Python schema/logo/endpoint validator (`scripts/validate_chains.py`).

## Run locally

```bash
npm install
npm run dev
```

### Type-checking & Chain Validation

```bash
npm run typecheck                  # Verify TypeScript types (tsc --noEmit)
python scripts/validate_chains.py  # Validate mainnet/testnet chain schemas, logos, and endpoints
```

## Build and deploy

```bash
npm run build   # output in dist/
```

Cloudflare Pages / Vercel / Netlify: build command `npm run build`, output directory `dist`.
The Vite build uses `base: '/'` so direct deep links (e.g. `/luxa/tx/<hash>`) load assets from `/assets/...` properly. LCD and RPC servers must send CORS headers (`Access-Control-Allow-Origin`) or the browser will block requests. Some features also use external services such as Skip Go and CoinGecko.

<img width="598" height="573" alt="image" src="https://github.com/user-attachments/assets/eed13c14-cb3c-4cfe-aeb6-1f97b96c7319" />
<img width="624" height="518" alt="image" src="https://github.com/user-attachments/assets/c0b5aa54-3d1e-4962-979a-38ab33605dbd" />
<img width="623" height="434" alt="image" src="https://github.com/user-attachments/assets/392a9b73-0a5f-40af-841f-0272300d32d9" />
<img width="625" height="384" alt="image" src="https://github.com/user-attachments/assets/2fb5916e-d874-4beb-a771-4eee51802902" />

## Add another network

Add one object for each distinct blockchain, matching the `Chain` interface in `src/types/chain.ts`. Put mainnets in `chains.json` and testnets in `chains.testnet.json`. Do not add duplicate entries for validators or endpoint providers; for example, LUXA (`luxa-1`) must have one network entry:

```json
{
  "id": "network-id",
  "name": "Network Name",
  "chainId": "chain-id-1",
  "type": "mainnet",
  "prefix": "prefix",
  "denom": "ubase",
  "display": "SYMBOL",
  "decimals": 6,
  "lcd": "https://network-lcd-address",
  "rpc": "https://network-rpc-address",
  "logo": "/logos/network-id.png"
}
```

Replace the example values with the network's details and add its logo to `public/logos/`. Entries in `chains.testnet.json` must use `"type": "testnet"`; entries in `chains.json` are for mainnets. Each chain entry has one primary `lcd` and `rpc` URL and may include ordered `lcdFallbacks` and `rpcFallbacks` arrays. The explorer retries these endpoints on network errors, timeouts, HTTP 429, and server errors, then remembers the last healthy endpoint for the session. Add validator/provider names and their public LUXA RPC/REST endpoints to `public/contributors.json` instead; use only `name`, `role`, `github`, and `contribution`, as in the existing entries.

### Adding a Chain Logo

1. Place a square logo image (`PNG` or `SVG`, recommended `128x128` or `192x192`) inside `public/logos/` (e.g. `public/logos/osmosis.png`).
2. Set `"logo": "/logos/<filename>"` on your chain object in the appropriate chain configuration file.
3. If a token logo is missing or fails to load in the DeFi Hub, the token badge falls back to the asset's initials.

## Roadmap

Scan Explorer is built to evolve from a fast, zero-backend multichain explorer into a full-featured Interchain analytics and governance platform comparable to **Mintscan**, **Big Dipper**, and **Keplr Dashboard**.

### Phase 1 — Foundation & Live Multichain Core (Completed)
- [x] Zero-backend LCD/RPC architecture with automatic endpoint failover and session caching
- [x] Blocks, transactions (messages, memos, gas, error logs), accounts, validators, uptime & parameters
- [x] IBC channels, relayer inspection, and CosmWasm smart contract viewer
- [x] Multi-chain directory (**11 Mainnets / 5 Testnets**) with TypeScript schema (`src/types/chain.ts`) & Python CI validator (`scripts/validate_chains.py`)
- [x] Wallet integrations: **Spider Vault** (Chrome / Firefox / Edge / Android), **Keplr**, and **Ledger** (USB & Bluetooth)
- [x] Dual URL routing (`BrowserRouter`, clean paths `/luxa/tx/...` + legacy hash routes `/#/luxa/tx/...`)
- [x] Governance proposals, vote tallies, and on-chain voting
- [x] Cosmos DeFi & Banking Hub (`/:chain/defi`): Skip Go swap quotes, multi-denom sends, delegations, and rewards

### Phase 2 — Mintscan-Class UX & Data Depth (In Progress)
- [ ] **Full TypeScript Migration:** Migrate remaining `.js`/`.jsx` modules (`pages.jsx`, `lib.js`, `keplr.jsx`, etc.) to strict TypeScript
- [ ] **Multi-Language Support (i18n):** Complete translations (`EN`, `IT`, `FR`, `ES`, `KO`, `ZH`) matching Spider Vault
- [ ] **Decoded Message & Event Inspector:** Human-readable cards for Bank, Staking, IBC, Authz, Feegrant, CosmWasm, and DEX messages (with raw JSON toggle)
- [ ] **Advanced Transaction Search & Filters:** Filter transactions by message type, sender/recipient, status (success/failed), date range, and memo
- [ ] **Rich IBC Packet Tracker:** End-to-end packet lifecycle view (`Send` → `Receive` → `Ack` / `Timeout`) with direct tx links on both source and destination chains

### Phase 3 — Validator Intelligence & Network Analytics
- [ ] **Validator Voting Power History:** Interactive charts for stake changes, commission edits, rank shifts, and missed-block trends
- [ ] **Validator Reliability Profiles:** Historical uptime (24h / 7d / 30d), slashing events, governance participation score, and self-bond ratio
- [ ] **Network Economics Dashboard:** Inflation, staking APR, bonded ratio, community pool balance, and supply breakdown charts
- [ ] **Live Chain Health & Status Monitor:** Real-time RPC/LCD latency, sync height, peer count, and fallback endpoint status matrix
- [ ] **Account Portfolio & Tax Export:** Historical balance snapshots, staking rewards summary, and downloadable CSV transaction exports

### Phase 4 — Governance, Security & Pro Wallet Actions
- [ ] **Governance Toolkit:** Full deposit tracking, turnout/quorum progress indicators, validator vote comparison matrix, and vote-with-reason UI
- [ ] **Authz & Feegrant Manager:** View, grant, and revoke delegated permissions and fee allowances directly from the browser
- [ ] **Multisig Transaction Hub:** Create, import, co-sign, and broadcast Cosmos multisig transactions inside the explorer
- [ ] **Contract Verification & Read/Write IDE:** Source-code verification badges, CosmWasm schema auto-forms, and query/execute simulation previews
- [ ] **Phishing & Risk Warnings:** Verified asset/contract badges, suspicious memo warnings, and malicious dApp origin checks

### Phase 5 — Ecosystem & Developer Platform
- [ ] **Optional Light Indexer API:** Plug-in indexing layer (opt-in, keeping zero-backend mode as default) for instant full-history search & rich lists
- [ ] **Public REST / WebSocket API & Status Page:** Open developer endpoints with uptime metrics and API documentation
- [ ] **Embeddable Widgets & Badges:** Live price, validator uptime, and governance status widgets for validator websites and docs
- [ ] **Automated Mirror & Chain Onboarding:** One-PR validator mirror templates and automated health checks for community-contributed chains
- [ ] **Mobile PWA & Push Alerts:** Installable Progressive Web App with optional alerts for validator jails, governance proposals, and large transfers

## Contributing, Governance & Security

**Scan Explorer** (`luxa-network/Scan-Explorer`) is an open-source, community-maintained explorer for **`luxa-1`** and the broader Cosmos ecosystem. Validators, RPC providers, and developers are invited to participate:

- **Add a Distinct Network:** Fork this repository and add one chain entry to `chains.json` with its primary CORS-enabled LCD/RPC endpoints and a logo in `public/logos/`. Do not create a new chain entry for a validator or RPC provider serving an existing network.
- **Add Validator or Provider Details:** Add your name and public LUXA RPC/REST endpoint contribution to `public/contributors.json`; this adds you to Contributors without creating another Networks card.
- **Host a Validator Mirror:** Deploy your own instance on Cloudflare Pages, Vercel, or Netlify (`npm run build` → `dist/`) and share your mirror URL in our community channels.

Please review the project guidelines before contributing:

- [Contributing Guidelines](CONTRIBUTING.md) — local setup, CORS requirements, and pull request standards.
- [Code of Conduct](CODE_OF_CONDUCT.md) — community participation standards.
- [Security Policy](SECURITY.md) — private vulnerability disclosure and coordinated remediation.

## License

Apache-2.0

## Ecosystem Contributors

Validators and community builders who contributed networks, RPC/LCD endpoints, or code to **Scan Explorer** are listed in [`public/contributors.json`](public/contributors.json).

| Validator / Contributor | Role | Contribution |
| :--- | :--- | :--- |
| [**Yassine Ouaadil**](https://github.com/yassineouaadil) | Founder & Lead Architect | Core Protocol, Explorer & Architecture |
| [**simohamed mohtaram**](https://github.com/simohamedmohtaram-star) | Contributor | Community contribution to Scan Explorer |
| [**AnnaSot83**](https://github.com/AnnaSot83) | Validator & RPC Provider | Added support for 5 Cosmos ecosystem networks |
| [**Vicky_Pulsican**](https://github.com/VickyPulsican) | Validator & RPC Provider | GenesisL1 network integration, LUXA validator & public RPC/REST |
| [**AlxVoy ⚡ ANODE.TEAM**](https://github.com/Voynitskiy) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**OneNov**](https://github.com/OneNov0209) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**NodeSafe**](https://github.com/cryptogemfunds) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**CodeBlockLabs**](https://github.com/pramonoutomo) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**dnsarz**](https://github.com/aidilfahmi) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**Vinjan.Inc**](https://github.com/vinjan23) | Validator & IBC Operator & RPC Provider | LUXA-1 validator & IBC Operator & Professional Infrastructure for the Interchain |
| [**Sr20de**](https://github.com/Sr20dem/) | Validator & RPC Provider | LUXA-1 validator & public RPC/REST infrastructure |
| [**Orbits Nodes**](https://github.com/OrbitsNodes) | Validator & IBC Operator | Independent Cosmos validator, IBC operator & LUXA-1 infrastructure |

### How to Be Listed

<img width="869" height="584" alt="image" src="https://github.com/user-attachments/assets/864c9920-a884-443f-870e-bc0037aa785c" />

Contributor entries in [`public/contributors.json`](public/contributors.json) should reflect a verifiable contribution, such as merged code, a distinct network integration, an active `luxa-1` validator, or a live public RPC/LCD endpoint. To request listing, open a pull request using the existing four-field schema: `name`, `role`, `github`, and `contribution`.
