# Changelog

All notable changes to **Scan Explorer** (`luxa-network/Scan-Explorer`) are documented in this file.

## [Unreleased] — 2026-12-11

### Added
- **Osmosis-Style DeFi Hub (`/:chain/defi`):** Added a dark-purple interface with a perspective-grid background and sidebar navigation for Trade, Send, Stake, and Portfolio.
- **Skip Go Token Swaps:** Added a searchable Cosmos asset catalog, live quote estimates, slippage controls, and Keplr transaction signing.
- **Staking & Reward Management:** Added validator delegation, staking reward claims, and a max-amount control that reserves native-token fees for swaps.
- **Token Transfers & Activity History:** Added multi-denomination transfers with optional memos, plus an in-session activity history for confirmed transactions.

### Scope
- Governance and voting actions are not part of the DeFi Hub; the explorer's existing governance features remain separate.

## [v0.4.0] — 2026-12-10

### Added
- **Ledger Hardware Wallet Support (`src/ledger.js`, `src/keplr.jsx`):**
  - Added zero-backend Ledger USB (WebHID) and Bluetooth (Web Bluetooth) connections using the Cosmos app, with chain-specific coin types and hardware-confirmed Amino transaction signing.
  - Added Ledger options to the three-step Connect Wallet modal alongside Spider Vault and Keplr.
- **Interactive IBC Channel Inspector (`/:chain/ibc/:port/:channel`):**
  - Added channel details for the bridge topology, ICS-07 light-client parameters, and counterparty connection.
  - Added live OUT / IN packet transaction queries compatible with Cosmos SDK v0.50+ (`query=`) and v0.47 (`events=`).
- **Dynamic On-Chain Module Detection:**
  - Replaced hardcoded network capability tags with live probes for EVM, CosmWasm, IBC, and RPC.
- **Animated Hero Typewriter & Terminal Notice:**
  - Added animated rotating hero headlines and multi-highlight telemetry summaries.
  - Added a looping terminal notice with a hover-reveal CONTRIBUTING.MD link.
- **Cosmos Provider Testnet & Faucet:**
  - Added Cosmos Provider Testnet with primary and fallback RPC/LCD endpoints.
  - Added `/:chain/faucet`, including wallet address autofill, live faucet-pool balance, testnet token requests, and transaction links.
  - Added the Faucet entry to the Ecosystem menu.

### Changed & Fixed
- **Enriched Block Detail View (`/:chain/block/:h`):** Added breadcrumb navigation, previous/all/latest controls, proposer resolution, header hashes, and commit signature details.
- **Header & Light Theme Contrast:**
  - Enlarged the active network emblem, tightened header spacing, and added a Network filter dropdown and Uptime status tile.
  - Kept the top navigation dark in Light Mode and improved contrast across Network cards, Latest Blocks, and Contributors.
  - Added yellow Testnet / green Mainnet indicators to the network switcher and clarified testnet-only faucet tokens.
  - Added a Mainnet/Testnet quick switch that opens the Provider faucet on Testnet and the LUXA dashboard on Mainnet.
- **Home & Chain Navigation:** Made the Scan Explorer logo and Home link return to `/`, while keeping the selected chain logo on chain pages and adding an Overview shortcut to the Blockchain menu.

## [v0.3.1] — 2026-12-07

### Added & Changed
- **Contracts Pagination:** Added 20-items-per-page pagination and search filtering on both `Contracts` and `Code IDs` tabs in `/:chain/contracts`.
- **Dedicated Validator Uptime & Validator Detail:**
  - Moved live block-signature **Uptime** into its own submenu item (`/:chain/uptime`) under **Staking & Gov**.
  - Enhanced `/:chain/validators` with status filtering (`Active`, `Inactive`, `Jailed`, `All`), Commission & Max Commission, Delegations, Power share, and validator FAQ.
  - Added `/:chain/validators/:valoper` (**ValidatorDetail**) with full metadata, Signing Activity (performance %, missed blocks, window), Self-delegation, and paginated Delegators list.
- **Staking Calculator & Enhanced Account Page:**
  - Added `/:chain/calculator` (**StakingCalculator**) with network inflation/APR, validator commission adjustment, and compounding options (`None`, `Daily`, `Weekly`, `Monthly`).
  - Enhanced `/:chain/account/:addr` with **Holdings** summary (Available, Delegated, Reward, Unbonding, Total), **Estimated Reward Rate** with direct link to Calculator, **Delegations** allocation percentages, and **Latest Transactions** (`All` / `Send` / `Receive`).
- **Unified Contributors Cards & Integration Rules:**
  - Redesigned **Contributors** cards with a unified black/white/yellow theme, real GitHub avatars, and clean collaboration descriptions without raw RPC/REST URLs.
  - Updated `CONTRIBUTING.md` and UI guidelines to enforce accepting only non-existing chains and equal, unified integration cards.

## [v0.3.0] — 2026-12-07

### Added
- **Dedicated Blockchain Pages:**
  - `/:chain/blocks` — Live blocks stream with height, block hash, tx count, average block time, and Newer/Older pagination.
  - `/:chain/transactions` — Recent transactions scanner across block windows with Newer/Older navigation and status badges.
  - `/:chain/assets` — Native, Factory, and IBC asset directory with supply totals, search filter, and denom copy.
  - `/:chain/parameters` — Live consensus parameters across `x/staking`, `x/slashing`, `x/mint`, `x/distribution`, and `x/gov`.
  - `/:chain/contracts` — CosmWasm smart contracts & Code IDs directory with search and interactive JSON Smart Query modal.
- **Spider Vault Wallet & Signing Support:**
  - Added `window.luxa` (LUXA Spider Vault) alongside `window.keplr` in `signingClient.js` and `keplr.jsx`, with a wallet selector in the Connect Wallet modal and reactive account-change listeners (`luxa#accountsChanged`, `keplr_keystorechange`).
- **Governance Proposal Submission:**
  - Added `+ New Proposal` form and `sendSubmitProposalTx` (`/cosmos.gov.v1.MsgSubmitProposal` with `v1beta1` fallback) directly on `/:chain/governance`.
- **Universal Topbar Search & Ordered Sub-Menus:**
  - Added compact Universal Search bar in the header (`/` keyboard shortcut) recognizing block heights, 64-char tx hashes, `prefix1...` accounts, `valoper1...` validators, validator monikers, and `#proposal` IDs.
  - Organized top navigation into clean dropdown sub-menus (**Home**, **Blockchain**, **Staking & Gov**, **Ecosystem**).
- **LUXA Video Ad Banner:**
  - Integrated the panoramic `1400x250` LUXA Partner Video Ad banner (`floating-ad-banner.mp4`) styled in LUXA theme colors with dismiss button.

## [v0.2.0] — 2026-12-06

### Added & Changed
- Rebranded explorer to **Scan Explorer** (`Scan Explorer v0.2.0`).
- Added automatic RPC/LCD endpoint failover and duplicate-chain validation checks (`scripts/validate_chains.py`).
- Added community validator endpoints and contributor profiles (`public/contributors.json`).

## [v0.1.0] — 2026-12-02

### Added
- Initial open-source zero-backend Cosmos SDK block explorer (`luxa-1`, Osmosis, Cosmos Hub, Celestia, Akash, Injective).
- Home dashboard, Block/Tx/Account/Validator/IBC/Chain Info views, Governance voting via Keplr, and TypeScript chain interfaces.
