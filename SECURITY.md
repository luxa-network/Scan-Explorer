# Security Policy

## Overview

The **LUXA Ecosystem** (`luxaecosystem`) is committed to maintaining the security of **Scan Explorer** (`scan.luxaecosystem.xyz`), our zero-backend blockchain explorer for the **LUXA Network (`luxa-1`)** and Cosmos IBC chains, and supporting responsible vulnerability disclosure.

This document defines how to report security vulnerabilities privately, outlines our remediation and coordinated disclosure workflow, and clarifies repository scope.

---

## Reporting a Vulnerability (Private Disclosure Required)

**Do not open a public GitHub issue, pull request, or discussion for a suspected security vulnerability.**

Please report all vulnerabilities affecting Scan Explorer, wallet signing integrations (Spider Vault / Keplr), RPC/LCD fallback handling, or `chains.json` validation privately through one of the following channels:

- **GitHub Private Vulnerability Reporting:** Use the **"Report a vulnerability"** button under the **Security** tab of this repository.
- **Email:** Contact the core security maintainers directly at **security@luxaecosystem.xyz**.

When submitting a report, please include:
1. A clear description of the vulnerability and its potential impact (e.g., XSS, transaction payload tampering, malicious endpoint injection, or CORS/CSP bypass).
2. Step-by-step reproduction instructions or a minimal proof-of-concept.
3. Affected file paths, routes, or commit hashes.

Submission of a report constitutes agreement to participate in **coordinated vulnerability disclosure**, allowing maintainers time to develop, verify, and deploy a fix before any public details are released.

---

## Scope

### In Scope
- Frontend source code (`src/`), transaction builders (`CosmosDeFiHub`, `@cosmjs/stargate` signing flows), and wallet connectors (`Spider Vault` / `Keplr`).
- Endpoint configuration, fallback logic (`src/lib.js`), and validation scripts (`scripts/validate_chains.py`, `chains.json`).
- Build and deployment configurations for `scan.luxaecosystem.xyz`.

### Out of Scope
- Upstream vulnerabilities in core Cosmos Stack repositories (`cosmos-sdk`, `cometbft`, `ibc-go`, `cosmwasm`) or third-party APIs (`Skip Go API`, `Keplr`, `Spider Vault` browser extension). Report core Cosmos Stack vulnerabilities directly through the [Cosmos Immunefi Bug Bounty Program](https://immunefi.com/).
- Public third-party RPC/LCD node availability or rate limits outside `luxaecosystem.xyz` infrastructure.
- Social engineering, phishing, or denial-of-service attacks against public infrastructure.

---

## Patch & Coordinated Disclosure Process

1. **Acknowledgment & Triage:** We aim to acknowledge private vulnerability reports within **48 hours** and provide an initial severity and impact assessment.
2. **Private Remediation:** All security fixes are developed and tested privately before merging into `main` to prevent exposing active users or connected wallets.
3. **Active Exploitation:** Any vulnerability confirmed to be under active exploitation is handled immediately as a critical incident with emergency mitigation and deployment ahead of scheduled releases.
4. **Public Advisory:** Once a fix is deployed to `scan.luxaecosystem.xyz` and tagged in a release, we publish a **GitHub Security Advisory (GHSA)** detailing:
   - Vulnerability description and affected versions
   - Severity classification and impact
   - Remediation details
   - Researcher attribution (unless anonymity is requested)

---

## Coordinated Disclosure Guidelines

- Public disclosure of vulnerability details (including GitHub issues, blog posts, or social media) is prohibited until maintainers have remediated the issue and confirmed the disclosure date.
- Good-faith security research conducted in accordance with this policy will not result in legal or community sanctions.
- Early or malicious disclosure that puts explorer users or wallet signers at risk may result in exclusion from future security acknowledgments or permanent restriction from `luxaecosystem` repositories under our [Code of Conduct](CODE_OF_CONDUCT.md).