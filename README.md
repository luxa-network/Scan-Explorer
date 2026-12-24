<img width="1324" height="628" alt="Scan Explorer" src="https://github.com/user-attachments/assets/d04c8f9d-d2dc-4050-88ec-726278b42e32" />

<p align="center">
  <a href="https://scan.luxaecosystem.xyz"><img src="https://img.shields.io/badge/Live_Explorer-scan.luxaecosystem.xyz-10b981?style=for-the-badge" alt="Live Explorer" /></a>
  <a href="https://luxaecosystem.xyz"><img src="https://img.shields.io/badge/Ecosystem-LUXA_Network-38bdf8?style=for-the-badge" alt="LUXA Ecosystem" /></a>
  <a href="https://ldex.luxaecosystem.xyz"><img src="https://img.shields.io/badge/Trade-LDEX-6366f1?style=for-the-badge" alt="Trade on LDEX" /></a>
  <a href="https://chromewebstore.google.com/detail/spider-vault/jfhaclclifggggclkpeakpgddohpdbmm"><img src="https://img.shields.io/badge/Wallet-Spider_Vault-f59e0b?style=for-the-badge" alt="Get Spider Vault" /></a>
  <a href="https://discord.gg/d9sXkQ7g8a"><img src="https://img.shields.io/badge/Community-Discord-5865F2?style=for-the-badge" alt="LUXA Discord community" /></a>
  <a href="https://github.com/sponsors/luxaecosystem"><img src="https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?style=for-the-badge" alt="Sponsor LUXA Ecosystem" /></a>
</p>

# Scan Explorer

Open-source, zero-backend Cosmos SDK block explorer and DeFi interface for the **LUXA Network (`luxa-1`)** and the broader Cosmos ecosystem. The frontend is built with React, Vite, and React Router, with TypeScript interfaces and type-checking support. Scan Explorer reads directly from public LCD (REST) and RPC endpoints; no project-owned backend or indexer is required.

**Supported networks:** LUXA (`luxa-1`), Osmosis (`osmosis-1`), Cosmos Hub (`cosmoshub-4`), Celestia (`celestia`), Noble (`noble-1`), Akash Network (`akashnet-2`), Injective (`injective-1`), Neutron (`neutron-1`), Kava (`kava_2222-10`), GenesisL1 (`genesis_29-2`), and Cosmos Provider Testnet (`provider`).

## Key Features

- **Live Network Dashboard:** Chain metadata strip, live block height, average block time, active validators, total supply, bonded/not-bonded tokens (`K`/`M`/`B` compact formatting with full-precision tooltips), and real-time recent block stream.
- **Chain Inspection:** Browse blocks, transactions (messages, memos, gas, and error logs), validators, accounts, delegations, IBC channels, and CosmWasm contracts.
- **Cosmos DeFi & Banking Hub (`/:chain/defi`):** Search Cosmos assets and token logos, request live Skip Go swap quotes, set slippage, sign swaps with Keplr, send multiple denominations with memos, delegate to validators, claim staking rewards, and review portfolio balances.
- **Wallet Support:** Connect with Keplr, Spider Vault, or Ledger; suggest chains to Keplr, preview balances, and access account details.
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
LCD and RPC servers must send CORS headers (`Access-Control-Allow-Origin`) or the browser will block requests. Some features also use external services such as Skip Go and CoinGecko.

<img width="1347" height="607" alt="image" src="https://github.com/user-attachments/assets/1472f876-3dab-4d5a-a148-4a41cc515d43" />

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

- [x] Home, blocks, transactions, validators, accounts, IBC channels
- [x] Governance proposals, vote tallies, and Keplr voting
- [x] Multi-chain directory (Mainnet/Testnet) and wallet integrations
- [x] TypeScript chain interfaces (`src/types/chain.ts`) and Python chain validator
- [x] CosmWasm contracts viewer
- [x] Cosmos DeFi & Banking Hub (swaps, transfers, staking, and rewards)
- [ ] Migrate remaining `.js`/`.jsx` modules to TypeScript
- [ ] Add interface translations (i18n)
- [ ] Add a validator voting-power history chart

## Contributing, Governance & Security

`luxa-explorer` is an open-source, community-maintained explorer for **`luxa-1`** and the broader Cosmos ecosystem. Validators, RPC providers, and developers are invited to participate:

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
| **Yassine Ouaadil** | Founder & Lead Architect (`luxa-1`) | Core Protocol, Explorer & Architecture |

### How to Be Listed
<img width="869" height="584" alt="image" src="https://github.com/user-attachments/assets/864c9920-a884-443f-870e-bc0037aa785c" />

Contributor entries in [`public/contributors.json`](public/contributors.json) should reflect a verifiable contribution, such as merged code, a distinct network integration, an active `luxa-1` validator, or a live public RPC/LCD endpoint. To request listing, open a pull request using the existing four-field schema: `name`, `role`, `github`, and `contribution`.
