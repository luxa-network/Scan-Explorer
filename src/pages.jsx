import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { C, chains, BONDED, api, fetchWithFallback, fmt, fmtCompact, short, ago, types, ibcDenom, useApi } from './lib.js';
import { Card, Pill, Copy, Table, Load, ValidatorAvatar } from './ui.jsx';
import { getValidatorLogo } from './validatorLogos.js';
import { useKeplr } from './keplr.jsx';
import { ChevronsUpDown, X } from 'lucide-react';

const UPTIME_PER_PAGE = 20;
const VALIDATORS_PER_PAGE = 20;
const need = (v, re) => { if (!re.test(v || '')) throw new Error('Invalid input'); return v; };
const to = p => '/' + C.id + p;
const decimalRewardToBaseUnits = amount => {
  const decimals = C.decimals ?? 6;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(amount));
  if (!match) throw new Error('Invalid staking reward amount');
  const fraction = (match[2] || '').slice(0, decimals).padEnd(decimals, '0');
  return BigInt(match[1]) * 10n ** BigInt(decimals) + BigInt(fraction || '0');
};

function normalizeProposal(proposal, govVersion, liveTally, tallyError) {
  const id = String(proposal.id ?? proposal.proposal_id ?? '0');
  const rawStatus = String(proposal.status || '');
  let status = 'Other';
  if (rawStatus.includes('VOTING')) status = 'Voting';
  else if (rawStatus.includes('PASSED')) status = 'Passed';
  else if (rawStatus.includes('REJECTED') || rawStatus.includes('FAILED')) status = 'Rejected';
  else if (rawStatus.includes('DEPOSIT')) status = 'Deposit';

  const firstMessage = Array.isArray(proposal.messages) && proposal.messages[0]
    ? proposal.messages[0]
    : null;
  const content = proposal.content || firstMessage?.content || firstMessage || {};
  const rawType = content['@type'] || firstMessage?.['@type'] || '';
  const typeLabel = rawType ? String(rawType).split('.').pop() : 'Proposal';
  const title = String(proposal.title || content.title || `Proposal #${id}`);
  const summary = String(proposal.summary || content.description || 'No description available');

  const tally = liveTally || proposal.final_tally_result || {};
  const yes = BigInt(tally.yes_count ?? tally.yes ?? 0);
  const no = BigInt(tally.no_count ?? tally.no ?? 0);
  const veto = BigInt(tally.no_with_veto_count ?? tally.no_with_veto ?? 0);
  const abstain = BigInt(tally.abstain_count ?? tally.abstain ?? 0);
  const totalVotes = yes + no + veto + abstain;
  const percentOf = value => (totalVotes > 0n ? Number((value * 10000n) / totalVotes) / 100 : 0);

  return {
    id,
    status,
    typeLabel,
    title,
    summary,
    govVersion,
    tallyError,
    totalVotes,
    yesPct: percentOf(yes),
    noPct: percentOf(no),
    vetoPct: percentOf(veto),
    abstainPct: percentOf(abstain),
  };
}

async function fetchAllGovernanceProposals(govVersion) {
  const proposals = [];
  let key = '';

  for (let page = 0; page < 100; page += 1) {
    const paginationKey = key
      ? `&pagination.key=${encodeURIComponent(key)}`
      : '';
    const response = await api(
      `/cosmos/gov/${govVersion}/proposals?pagination.limit=100&pagination.count_total=true${paginationKey}`,
    );
    if (!Array.isArray(response.proposals)) {
      throw new Error('Governance API returned an invalid proposals list');
    }

    proposals.push(...response.proposals);
    const nextKey = response.pagination?.next_key;
    if (!nextKey) break;
    key = String(nextKey);
  }

  return proposals;
}

function LogoOrText({ logo, label, size = 18 }) {
  const [failed, setFailed] = useState(false);
  if (logo && !failed) {
    return (
      <img
        src={logo}
        alt={label || ''}
        title={label}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        style={{ width: size, height: size, objectFit: 'contain', borderRadius: '50%', verticalAlign: 'middle' }}
      />
    );
  }
  return <span>{label}</span>;
}

function safeHttpsUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function isContributor(value) {
  return value !== null
    && typeof value === 'object'
    && typeof value.name === 'string'
    && typeof value.role === 'string'
    && typeof value.contribution === 'string';
}

async function consensusAddressFromValidator(validator) {
  const key = validator.consensus_pubkey?.key;
  if (!key) return '';
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto is unavailable in this browser');

  const bytes = Uint8Array.from(atob(key), character => character.charCodeAt(0));
  // CometBFT validator addresses are the first 20 bytes of SHA-256(pubkey).
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 20)].map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) if ((b >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
function bech32HrpExpand(hrp) {
  const ret = [];
  for (let i = 0; i < hrp.length; i += 1) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i += 1) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}
function bech32Encode(hrp, data5bit) {
  const combined = [...data5bit, 0, 0, 0, 0, 0, 0];
  const mod = bech32Polymod([...bech32HrpExpand(hrp), ...combined]) ^ 1;
  const chk = [];
  for (let i = 0; i < 6; i += 1) chk.push((mod >> (5 * (5 - i))) & 31);
  return `${hrp}1${[...data5bit, ...chk].map(d => BECH32_CHARSET[d]).join('')}`;
}
function bech32DecodeWords(addr) {
  const pos = (addr || '').lastIndexOf('1');
  if (pos < 1 || pos + 7 > addr.length) return null;
  const data = [];
  for (let i = pos + 1; i < addr.length; i += 1) {
    const idx = BECH32_CHARSET.indexOf(addr[i].toLowerCase());
    if (idx === -1) return null;
    data.push(idx);
  }
  return data.slice(0, -6);
}
export function valoperToAccount(valoper, prefix) {
  try {
    const words = bech32DecodeWords(valoper);
    return words ? bech32Encode(prefix, words) : '';
  } catch {
    return '';
  }
}
function hexToBech32(hex, hrp) {
  try {
    const bytes = (hex || '').match(/.{1,2}/g)?.map(b => parseInt(b, 16)) || [];
    if (!bytes.length) return '';
    const words = [];
    let acc = 0;
    let bits = 0;
    for (const value of bytes) {
      acc = (acc << 8) | value;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        words.push((acc >> bits) & 31);
      }
    }
    if (bits > 0) words.push((acc << (5 - bits)) & 31);
    return bech32Encode(hrp, words);
  } catch {
    return '';
  }
}

const chainCapsCache = new Map();

async function probeChainOnChain(chain) {
  if (chainCapsCache.has(chain.id)) return chainCapsCache.get(chain.id);

  const lcds = [
    ...(Array.isArray(chain.lcds) ? chain.lcds : []),
    ...(Array.isArray(chain.lcdFallbacks) ? chain.lcdFallbacks : []),
    ...(chain.lcd ? [chain.lcd] : []),
  ].filter(Boolean);
  const rpcs = [
    ...(Array.isArray(chain.rpcs) ? chain.rpcs : []),
    ...(Array.isArray(chain.rpcFallbacks) ? chain.rpcFallbacks : []),
    ...(chain.rpc ? [chain.rpc] : []),
  ].filter(Boolean);

  const probeLcd = async path => {
    for (const base of lcds) {
      const clean = String(base).replace(/\/+$/, '');
      if (!clean) continue;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const res = await fetch(`${clean}${path}`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) return await res.json();
      } catch {
        clearTimeout(timer);
      }
    }
    return null;
  };

  const probeRpc = async () => {
    for (const base of rpcs) {
      const clean = String(base).replace(/\/+$/, '');
      if (!clean) continue;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const res = await fetch(`${clean}/status`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const json = await res.json();
          const syncInfo = json?.result?.sync_info;
          if (syncInfo && syncInfo.catching_up !== true) return true;
        }
      } catch {
        clearTimeout(timer);
      }
    }
    return false;
  };

  const [wasmRes, ethermintEvm, evmosEvm, ibcRes, rpcOk] = await Promise.all([
    probeLcd('/cosmwasm/wasm/v1/code?pagination.limit=1'),
    probeLcd('/ethermint/evm/v1/params'),
    probeLcd('/evmos/evm/v1/params'),
    probeLcd('/ibc/apps/transfer/v1/params'),
    probeRpc(),
  ]);

  const caps = {
    loading: false,
    wasm: Boolean(wasmRes && Array.isArray(wasmRes.code_infos)),
    evm: Boolean(
      ethermintEvm?.params ||
      evmosEvm?.params ||
      chain.evm === true ||
      chain.accountType === 'ethermint' ||
      String(chain.coinType || '') === '60'
    ),
    ibc: Boolean(ibcRes?.params),
    rpc: Boolean(rpcOk),
  };
  chainCapsCache.set(chain.id, caps);
  return caps;
}

function TerminalContributorNotice() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', margin: '18px 0 8px' }}>
      <a
        href="https://github.com/luxa-network/Scan-Explorer/blob/main/CONTRIBUTING.md"
        target="_blank"
        rel="noopener noreferrer"
        className="gooey-cta"
        title="Open CONTRIBUTING.md on GitHub"
      >
        <span className="gooey-cta-main">CONTRIBUTING.MD</span>
        <span className="gooey-cta-bridge" aria-hidden="true" />
        <span className="gooey-cta-orb" aria-hidden="true">↗</span>
      </a>
    </div>
  );
}

export function Networks({ chains: networkList = chains, onSelectChain } = {}) {
  const [tab, setTab] = useState('All');
  const [capsMap, setCapsMap] = useState(() => {
    const init = {};
    for (const c of networkList) {
      if (chainCapsCache.has(c.id)) init[c.id] = chainCapsCache.get(c.id);
    }
    return init;
  });

  useEffect(() => {
    let active = true;
    networkList.forEach(chain => {
      if (chainCapsCache.has(chain.id)) return;
      probeChainOnChain(chain).then(caps => {
        if (active) setCapsMap(prev => ({ ...prev, [chain.id]: caps }));
      });
    });
    return () => { active = false; };
  }, [networkList]);

  const mainnets = networkList.filter(chain => (chain.type || 'mainnet') === 'mainnet');
  const testnets = networkList.filter(chain => chain.type === 'testnet');
  const visible = tab === 'mainnet' ? mainnets : tab === 'testnet' ? testnets : networkList;

  return (
    <section className="qstake-section">
      <div className="qstake-head">
        <div>
          <h2 style={{ margin: 0 }}>Networks</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Select a network to stake directly with Keplr or open its block explorer
          </p>
        </div>
        <div className="net-select-box">
          <label htmlFor="net-filter-select" className="net-select-label">Network</label>
          <div className="net-select-field">
            <select
              id="net-filter-select"
              value={tab}
              onChange={e => setTab(e.target.value)}
              aria-label="Filter networks by type"
            >
              <option value="All">All Networks ({networkList.length})</option>
              <option value="mainnet">Mainnet ({mainnets.length})</option>
              <option value="testnet">Testnet ({testnets.length})</option>
            </select>
            <div className="net-select-icons">
              {tab !== 'All' && (
                <button
                  type="button"
                  className="net-select-clear"
                  onClick={() => setTab('All')}
                  aria-label="Reset network filter"
                  title="Show All Networks"
                >
                  <X size={14} />
                </button>
              )}
              <ChevronsUpDown size={15} className="net-select-chev" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      <TerminalContributorNotice />

      {visible.length === 0 ? (
        <div className="empty-net">
          <p style={{ margin: 0, fontWeight: 700 }}>No testnet networks configured yet</p>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 13.5 }}>
            Want to add a Cosmos testnet? Open a Pull Request on{' '}
            <a href="https://github.com/luxa-network/Scan-Explorer/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener noreferrer">
              Contributing Guide
            </a>{' '}
            and add an entry with <code>"type": "testnet"</code> to <code>chains.testnet.json</code>.
          </p>
        </div>
      ) : (
        <div className="qstake-grid">
          {visible.map(chain => {
            const isTestnet = chain.type === 'testnet';
            const caps = capsMap[chain.id] || { loading: true, wasm: false, evm: false, ibc: false, rpc: false };
            const isHybrid = caps.evm && (caps.wasm || caps.ibc);

            return (
              <div key={chain.id} className="qstake-card">
                {isTestnet && <span className="qstake-badge-test">Testnet</span>}
                <div className="qstake-avatar-wrap">
                  <img
                    src={chain.logo || '/logos/logo_luxa.png'}
                    alt={chain.name}
                    width={76}
                    height={76}
                    className={`qstake-avatar${chain.id === 'luxa' ? ' qstake-avatar-luxa' : ''}`}
                  />
                </div>

                <div className="qstake-title">{chain.name}</div>
                <div className="qstake-sub">{chain.chainId} · {chain.display}</div>

                <div className="qstake-actions">
                  <Link
                    to={`/${chain.id}/staking`}
                    onClick={() => onSelectChain?.(chain)}
                    className="qstake-btn primary"
                  >
                    STAKE NOW
                  </Link>
                  <Link
                    to={`/${chain.id}`}
                    onClick={() => onSelectChain?.(chain)}
                    className="qstake-btn secondary"
                  >
                    EXPLORER
                  </Link>
                </div>

                <div
                  className="qstake-meta"
                  title={caps.loading ? 'Probing on-chain modules…' : isHybrid ? 'Hybrid EVM + Cosmos SDK' : 'On-chain verified modules'}
                >
                  {caps.evm && (
                    <>
                      <span className="qstake-tag on">evm</span>
                      <span>/</span>
                    </>
                  )}
                  <span className={caps.wasm ? 'qstake-tag on' : 'qstake-tag'}>wasm</span>
                  <span>/</span>
                  <span className={caps.ibc ? 'qstake-tag on' : 'qstake-tag'}>ibc</span>
                  <span>/</span>
                  <span className={caps.rpc ? 'qstake-tag on' : 'qstake-tag'}>rpc</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const cgCache = new Map();

function PriceChartCard({ chainId, symbol }) {
  const cgId = C.coingeckoId || null;
  const osmosisDenom = C.osmosisDenom || null;
  const defillamaId = C.defillamaId || null;
  const hasMarketPriceSource = Boolean(cgId || osmosisDenom || defillamaId);
  const [state, setState] = useState(() => {
    const cached = cgId ? cgCache.get(cgId) : null;
    return cached && Date.now() - cached.ts < 120000
      ? { loading: false, ...cached }
      : { loading: hasMarketPriceSource, data: null, error: '' };
  });
  const [hoverIdx, setHoverIdx] = useState(null);

  useEffect(() => {
    if (!hasMarketPriceSource) {
      setState({ loading: false, data: null, error: 'No price source is configured for this token.' });
      return undefined;
    }

    const cached = cgId ? cgCache.get(cgId) : null;
    if (cached && Date.now() - cached.ts < 120000) {
      setState({ loading: false, ...cached });
      return undefined;
    }
    const ctrl = new AbortController();
    let active = true;
    const failures = [];

    const usePrice = (source, data) => {
      if (!active) return;
      const payload = { source, data, error: '' };
      if (source === 'CoinGecko' && cgId) {
        cgCache.set(cgId, { ...payload, ts: Date.now() });
      }
      setState({ loading: false, ...payload });
    };

    setState(s => ({ ...s, loading: true, error: '' }));

    async function loadPrice() {
      if (cgId) {
        try {
          const response = await fetch(
            `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(cgId)}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`,
            { signal: ctrl.signal },
          );
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const priceResponse = await response.json();
          const coin = priceResponse?.[cgId];
          const price = Number(coin?.usd);
          if (Number.isFinite(price) && price > 0) {
            let points = [];
            try {
              const chartResponse = await fetch(
                `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(cgId)}/market_chart?vs_currency=usd&days=1`,
                { signal: ctrl.signal },
              );
              if (!chartResponse.ok) throw new Error(`HTTP ${chartResponse.status}`);
              const chartData = await chartResponse.json();
              points = (Array.isArray(chartData?.prices) ? chartData.prices : [])
                .map(([time, value]) => ({ t: time, p: Number(value) }))
                .filter(point => Number.isFinite(point.p));
            } catch (error) {
              if (error?.name === 'AbortError') return;
            }
            usePrice('CoinGecko', {
              price,
              change24h: Number.isFinite(Number(coin.usd_24h_change)) ? Number(coin.usd_24h_change) : null,
              vol24h: Number.isFinite(Number(coin.usd_24h_vol)) ? Number(coin.usd_24h_vol) : null,
              points,
            });
            return;
          }
          failures.push('CoinGecko returned no price.');
        } catch (error) {
          if (error?.name === 'AbortError') return;
          failures.push(`CoinGecko: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      if (osmosisDenom) {
        try {
          const response = await fetch(
            `https://sqs.osmosis.zone/tokens/prices?base=${encodeURIComponent(osmosisDenom)}`,
            { signal: ctrl.signal },
          );
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const priceResponse = await response.json();
          const quotePrices = priceResponse?.[osmosisDenom] || {};
          const usdQuote = Object.entries(quotePrices).find(([quoteDenom]) =>
            quoteDenom.toLowerCase().endsWith('/allusdc'),
          );
          const price = Number(usdQuote?.[1]);
          if (!Number.isFinite(price) || price <= 0) throw new Error('No USD-priced Osmosis pool was found.');
          usePrice('Osmosis SQS', { price, change24h: null, vol24h: null, points: [] });
          return;
        } catch (error) {
          if (error?.name === 'AbortError') return;
          failures.push(`Osmosis: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      if (defillamaId) {
        try {
          const response = await fetch(
            `https://coins.llama.fi/prices/current/${defillamaId}`,
            { signal: ctrl.signal },
          );
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const priceResponse = await response.json();
          const price = Number(priceResponse?.coins?.[defillamaId]?.price);
          if (!Number.isFinite(price) || price <= 0) throw new Error('No price was returned for this asset.');
          usePrice('DefiLlama', { price, change24h: null, vol24h: null, points: [] });
          return;
        } catch (error) {
          if (error?.name === 'AbortError') return;
          failures.push(`DefiLlama: ${error instanceof Error ? error.message : String(error)}`);
        }
      }

      if (active) {
        setState({
          loading: false,
          data: null,
          error: failures.join(' · ') || 'No price source is configured for this token.',
        });
      }
    }

    loadPrice();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [cgId, osmosisDenom, defillamaId, hasMarketPriceSource]);

  const fmtUsd = v => {
    if (!Number.isFinite(v) || v === 0) return '$0.00';
    if (v >= 1) return `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
    return `$${v.toFixed(4)}`;
  };
  const fmtVol = v => {
    if (!Number.isFinite(v) || v <= 0) return '—';
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
    return `$${v.toFixed(0)}`;
  };

  if (!hasMarketPriceSource && C.priceSourceName && C.priceSourceUrl && C.priceSourceBadge) {
    return (
      <div className="card price-chart-card">
        <div>
          <span className="k">Price — {symbol}</span>
          <div className="price-main">
            <span className="price-val">{C.priceUnavailableLabel || 'N/A'}</span>
            <span className="pill ok">{C.priceSourceBadge}</span>
          </div>
          <p className="muted" style={{ marginTop: 12, fontSize: 13.5 }}>
            {C.priceSourceDescription || `${symbol} price is available from ${C.priceSourceName}.`}
          </p>
        </div>
        <div className="price-chart-foot">
          <span>DEX: {C.priceSourceName}</span>
          <a href={C.priceSourceUrl} target="_blank" rel="noopener noreferrer">Trade on {C.priceSourceName} ↗</a>
        </div>
      </div>
    );
  }

  const d = state.data;
  const pts = d?.points || [];
  const isUp = (d?.change24h ?? 0) >= 0;
  const strokeColor = isUp ? '#4ade80' : '#f87171';
  const gradId = `cg-grad-${chainId}`;

  const W = 600;
  const H = 160;
  const padL = 48;
  const padR = 8;
  const padT = 10;
  const padB = 10;

  let pathD = '';
  let areaD = '';
  let minP = 0;
  let maxP = 0;
  const coords = [];

  if (pts.length > 1) {
    minP = Math.min(...pts.map(x => x.p));
    maxP = Math.max(...pts.map(x => x.p));
    const span = maxP - minP || (maxP * 0.01) || 1;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    pts.forEach((pt, i) => {
      const x = padL + (i / (pts.length - 1)) * innerW;
      const y = padT + (1 - (pt.p - minP) / span) * innerH;
      coords.push({ x, y, ...pt });
    });
    pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    areaD = `${pathD} L${coords[coords.length - 1].x.toFixed(1)},${H - padB} L${coords[0].x.toFixed(1)},${H - padB} Z`;
  }

  const activePt = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const ticks = pts.length > 1 ? [maxP, (maxP + minP) / 2, minP] : [];

  return (
    <div className="card price-chart-card">
      <div className="price-chart-head">
        <div>
          <span className="k">{state.source === 'CoinGecko' ? 'Price (24h)' : `Price — ${symbol}`}</span>
          <div className="price-main">
            <span className="price-val">{state.loading ? '…' : d ? fmtUsd(d.price) : 'N/A'}</span>
            {d && Number.isFinite(d.change24h) && (
              <span className={`price-chg ${isUp ? 'up' : 'dn'}`}>
                ({isUp ? '+' : ''}{d.change24h.toFixed(2)}%)
              </span>
            )}
          </div>
        </div>
        <span className="card-badge">{state.source || `${symbol} / USD`}</span>
      </div>

      <div className="price-svg-wrap" onMouseLeave={() => setHoverIdx(null)}>
        {state.error && <p className="muted" style={{ fontSize: 13 }}>{state.error}</p>}
        {!state.error && d && pts.length <= 1 && (
          <p className="muted" style={{ fontSize: 13 }}>
            Live price from {state.source}; 24-hour chart is unavailable from this source.
          </p>
        )}
        {!state.error && pts.length > 1 && (
          <>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              onMouseMove={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * W;
                const ratio = Math.max(0, Math.min(1, (relX - padL) / (W - padL - padR)));
                setHoverIdx(Math.round(ratio * (coords.length - 1)));
              }}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {ticks.map((t, idx) => {
                const y = padT + (idx / 2) * (H - padT - padB);
                return (
                  <g key={idx}>
                    <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
                    <text x={0} y={y + 4} fill="#94a3b8" fontSize="10" fontFamily="ui-monospace,monospace">{fmtUsd(t)}</text>
                  </g>
                );
              })}
              <path d={areaD} fill={`url(#${gradId})`} />
              <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
              {activePt && (
                <>
                  <line x1={activePt.x} y1={padT} x2={activePt.x} y2={H - padB} stroke="rgba(148,163,184,0.45)" strokeDasharray="3 3" />
                  <circle cx={activePt.x} cy={activePt.y} r="4.5" fill={strokeColor} stroke="#060e1a" strokeWidth="2" />
                </>
              )}
            </svg>
            {activePt && (
              <div className="price-tooltip mono">
                {fmtUsd(activePt.p)} · {new Date(activePt.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
          </>
        )}
      </div>

      <div className="price-chart-foot">
        <span>24h Volume: <b>{d ? fmtVol(d.vol24h) : '—'}</b></span>
        {state.source === 'CoinGecko' && cgId ? (
          <a href={`https://www.coingecko.com/en/coins/${cgId}`} target="_blank" rel="noopener noreferrer">
            Chart by CoinGecko.com ↗
          </a>
        ) : state.source ? (
          <span>Price source: {state.source}</span>
        ) : null}
      </div>
    </div>
  );
}

export function Home() {
  const { chain } = useParams();
  const s = useApi(async () => {
    const [latest, sup, vals, pool, infRes] = await Promise.all([
      api('/cosmos/base/tendermint/v1beta1/blocks/latest'),
      api('/cosmos/bank/v1beta1/supply/by_denom?denom=' + C.denom),
      api(BONDED),
      api('/cosmos/staking/v1beta1/pool'),
      api('/cosmos/mint/v1beta1/inflation').catch(() => null),
    ]);
    const h = Number(latest.block.header.height);
    const prev = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(i => api('/cosmos/base/tendermint/v1beta1/blocks/' + (h - i)).catch(() => null)));
    const blocks = [latest, ...prev.filter(Boolean)];
    let avgBlockTime = null;
    if (blocks.length >= 2) {
      const tNewest = new Date(blocks[0].block.header.time).getTime();
      const tOldest = new Date(blocks[blocks.length - 1].block.header.time).getTime();
      const diffSec = (tNewest - tOldest) / 1000 / (blocks.length - 1);
      if (diffSec > 0 && diffSec < 120) avgBlockTime = diffSec.toFixed(1) + 's';
    }
    const recentTxs = blocks.reduce((acc, b) => acc + (b.block.data.txs?.length || 0), 0);
    return {
      h, blocks, avgBlockTime, recentTxs,
      supply: BigInt(sup.amount.amount),
      staked: BigInt(pool.pool.bonded_tokens),
      vals: vals.validators.length,
      inflation: infRes?.inflation != null ? Number(infRes.inflation) : null,
    };
  }, [chain], 8000);
  return (
    <Load s={s}>{d => {
      const pct = d.supply > 0n ? Number((d.staked * 10000n) / d.supply) / 100 : 0;
      const notBonded = d.supply > d.staked ? d.supply - d.staked : 0n;
      const assetBadge = <LogoOrText logo={C.logo} label={C.display} size={18} />;
      return (<>
        <div className="chain-strip">
          <span className="badge">{C.type || 'mainnet'}</span>
          <span>Chain ID: <code>{C.chainId}</code></span>
          <span>Denom: <code>{C.denom}</code></span>
          <span>Token: <b>{C.display}</b> ({C.decimals ?? 6} dec)</span>
          <span className="strip-right"><span className="live">● Live</span> {d.avgBlockTime ? `~${d.avgBlockTime} block time` : 'Synced'}</span>
        </div>

        <div className="price-hero-grid">
          <PriceChartCard chainId={C.id} symbol={C.display} />
          <div className="price-side-stack">
            <Card
              k="Height"
              badge={d.avgBlockTime ? `~${d.avgBlockTime}` : 'LIVE'}
              v={<Link to={to('/block/' + d.h)}>{d.h.toLocaleString()}</Link>}
              hint={`${d.recentTxs} txs in last ${d.blocks.length} blocks`}
            />
            <Card
              k="Staked"
              badge={`${pct}%`}
              v={<span className="exact-val" title={`${fmt(d.staked)} / ${fmt(d.supply)} ${C.display}`}>{fmtCompact(d.staked)} / {fmtCompact(d.supply)}</span>}
              hint={`Not bonded: ${fmtCompact(notBonded)} ${C.display}`}
            />
            <Card
              k="Inflation"
              badge={`${d.vals} Validators`}
              v={d.inflation !== null ? `${(d.inflation * 100).toFixed(2)}%` : '0.00%'}
              hint={`${d.vals} bonded consensus nodes`}
            />
          </div>
        </div>
        <h2>Recent block stream <span className="live">● live</span></h2>
        <div className="block-strip">
          {d.blocks.map(b => {
            const bh = b.block.header.height;
            const txCount = b.block.data.txs?.length || 0;
            return (
              <Link key={bh} to={to('/block/' + bh)} className="b-tile" title={`Block #${bh} · ${txCount} txs`}>
                <span className="b-h">#{Number(bh).toLocaleString()}</span>
                <span className="b-meta">{txCount} tx · {ago(b.block.header.time)}</span>
              </Link>
            );
          })}
        </div>
        <h2 className="blocks-heading">
          Latest blocks
          <span className="live-pill">
            <span className="live-dot" />
            live
          </span>
        </h2>
        <div className="scroll blocks-box">
          <table>
            <thead>
              <tr>
                <th>Height</th>
                <th>Time</th>
                <th>Txs</th>
                <th>Proposer</th>
              </tr>
            </thead>
            <tbody>
              {d.blocks.map(b => {
                const bh = b.block.header.height;
                const txCount = b.block.data.txs?.length || 0;
                return (
                  <tr key={bh}>
                    <td>
                      <Link to={to('/block/' + bh)} className="blk-link">
                        {bh}
                      </Link>
                    </td>
                    <td className="blk-time">{ago(b.block.header.time)}</td>
                    <td>
                      <span className={txCount > 0 ? 'tx-chip has-tx' : 'tx-chip'}>
                        {txCount}
                      </span>
                    </td>
                    <td>
                      <code className="prop-code">{short(b.block.header.proposer_address)}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>);
    }}</Load>
  );
}

export function Block() {
  const { chain, h } = useParams();
  const s = useApi(async () => {
    need(h, /^\d{1,12}$/);
    const [b, latestRes, t, valsRes] = await Promise.all([
      api('/cosmos/base/tendermint/v1beta1/blocks/' + h),
      api('/cosmos/base/tendermint/v1beta1/blocks/latest').catch(() => null),
      api('/cosmos/tx/v1beta1/txs/block/' + h).catch(() => ({ tx_responses: [] })),
      api(BONDED).catch(() => ({ validators: [] })),
    ]);

    const hd = b.block.header;
    const blockHash = b.block_id?.hash || '';
    const latestHeight = Number(latestRes?.block?.header?.height || h);
    const proposerHex = (hd.proposer_address || '').toUpperCase();

    let proposerVal = null;
    for (const v of (valsRes?.validators || [])) {
      const hex = await consensusAddressFromValidator(v).catch(() => '');
      if (hex && hex === proposerHex) {
        proposerVal = v;
        break;
      }
    }

    const txs = t.tx_responses || [];
    const totalGasUsed = txs.reduce((acc, r) => acc + BigInt(r.gas_used || 0), 0n);
    const totalGasWanted = txs.reduce((acc, r) => acc + BigInt(r.gas_wanted || 0), 0n);

    return {
      hd,
      blockHash,
      latestHeight,
      proposerHex,
      proposerVal,
      rs: txs,
      totalGasUsed,
      totalGasWanted,
      evidenceCount: b.block?.evidence?.evidence?.length || 0,
      signaturesCount: b.block?.last_commit?.signatures?.filter(sig => sig.signature)?.length || 0,
    };
  }, [chain, h]);

  return (
    <Load s={s}>{({ hd, blockHash, latestHeight, proposerHex, proposerVal, rs, totalGasUsed, totalGasWanted, evidenceCount, signaturesCount }) => {
      const blockNum = Number(h);
      const hasPrev = blockNum > 1;
      const hasNext = blockNum < latestHeight;
      const moniker = proposerVal?.description?.moniker || '';

      return (<>
        <div className="block-nav-bar">
          <div className="crumbs">
            <Link to={to('/')}>{C.name}</Link> / <Link to={to('/blocks')}>Blocks</Link> / <span>#{blockNum.toLocaleString()}</span>
          </div>

          <div className="block-nav-pills">
            <Link to={to('/blocks')} className="stake-btn ghost" style={{ textDecoration: 'none' }}>
              ☰ All Blocks
            </Link>
            {hasPrev ? (
              <Link to={to('/block/' + (blockNum - 1))} className="stake-btn ghost" style={{ textDecoration: 'none' }}>
                ← Block #{(blockNum - 1).toLocaleString()}
              </Link>
            ) : (
              <button type="button" className="stake-btn ghost" disabled>← Previous</button>
            )}
            {hasNext ? (
              <Link to={to('/block/' + (blockNum + 1))} className="stake-btn" style={{ textDecoration: 'none' }}>
                Block #{(blockNum + 1).toLocaleString()} →
              </Link>
            ) : (
              <button type="button" className="stake-btn ghost" disabled>Latest Block</button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <h2 style={{ margin: 0 }}>Block #{blockNum.toLocaleString()}</h2>
          <span className="pill ok">{ago(hd.time)}</span>
          {blockNum === latestHeight && <span className="card-badge">LATEST</span>}
        </div>

        <div className="cards" style={{ marginBottom: 18 }}>
          <Card
            k="Time"
            v={new Date(hd.time).toLocaleString()}
            hint={hd.time}
          />
          <Card
            k="Transactions"
            v={rs.length}
            hint={rs.length ? `Gas: ${totalGasUsed.toLocaleString()} / ${totalGasWanted.toLocaleString()}` : 'Empty block'}
          />
          <Card
            k="Chain"
            v={<Link to={to('/info')} style={{ color: 'var(--tx)' }}>{hd.chain_id}</Link>}
            hint={`Height #${blockNum.toLocaleString()} of #${latestHeight.toLocaleString()}`}
          />
          <Card
            k="Proposer"
            v={proposerVal
              ? <Link to={to('/validators/' + proposerVal.operator_address)} style={{ color: 'var(--ac)' }}>{moniker}</Link>
              : <span className="mono">{short(proposerHex, 10)}</span>}
            hint={signaturesCount ? `${signaturesCount} validator commit signatures` : 'Consensus proposer'}
          />
        </div>

        <div className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 12px' }}>Block Header Details</h3>
          <div className="kv">
            <div>Block Hash</div>
            <div className="mono">
              {blockHash ? <>{blockHash} <Copy text={blockHash} /></> : '—'}
            </div>

            <div>Proposer Address</div>
            <div className="mono">
              {proposerVal ? (
                <>
                  <Link to={to('/validators/' + proposerVal.operator_address)}>{moniker}</Link>{' '}
                  <span className="muted">({proposerHex})</span> <Copy text={proposerHex} />
                </>
              ) : (
                <>{proposerHex || '—'} {proposerHex && <Copy text={proposerHex} />}</>
              )}
            </div>

            <div>App / Block Version</div>
            <div className="mono">
              App v{hd.version?.app ?? '0'} · Block v{hd.version?.block ?? '0'}
            </div>

            <div>Commit Signatures</div>
            <div className="mono">{signaturesCount} signed · {evidenceCount} evidence</div>

            <div>Validators Hash</div>
            <div className="mono">
              {hd.validators_hash ? <>{short(hd.validators_hash, 18)} <Copy text={hd.validators_hash} /></> : '—'}
            </div>

            <div>Consensus Hash</div>
            <div className="mono">
              {hd.consensus_hash ? <>{short(hd.consensus_hash, 18)} <Copy text={hd.consensus_hash} /></> : '—'}
            </div>

            <div>App State Hash</div>
            <div className="mono">
              {hd.app_hash ? <>{short(hd.app_hash, 18)} <Copy text={hd.app_hash} /></> : '—'}
            </div>
          </div>
        </div>

        <h3 style={{ marginBottom: 10 }}>Transactions ({rs.length})</h3>
        {rs.length ? (
          <Table
            head={['Status', 'Tx Hash', 'Messages', 'Gas Used / Wanted']}
            rows={rs.map(r => [
              <Pill key="status" ok={r.code === 0} label={r.code === 0 ? 'Success' : `Err ${r.code}`} />,
              <span key="tx" className="mono">
                <Link to={to('/tx/' + r.txhash)}>{short(r.txhash, 14)}</Link> <Copy text={r.txhash} />
              </span>,
              <span key="msg" className="tag">{types(r).join(', ') || 'Tx'}</span>,
              <span key="gas" className="mono muted">{Number(r.gas_used || 0).toLocaleString()} / {Number(r.gas_wanted || 0).toLocaleString()}</span>,
            ])}
          />
        ) : (
          <div className="card" style={{ padding: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <span className="muted">No transactions included in block #{blockNum.toLocaleString()}.</span>
            <Link to={to('/transactions')} style={{ fontSize: 13 }}>Browse latest network transactions →</Link>
          </div>
        )}
      </>);
    }}</Load>
  );
}

export function Tx() {
  const { chain, hash } = useParams();
  const s = useApi(async () => (await api('/cosmos/tx/v1beta1/txs/' + need(hash, /^[0-9A-Fa-f]{64}$/))).tx_response, [chain, hash]);
  return (
    <Load s={s}>{r => (<>
      <h2>Transaction</h2>
      <p className="mono">{r.txhash} <Copy text={r.txhash} /></p>
      <div className="cards">
        <Card k="Status" v={<Pill ok={r.code === 0} />} />
        <Card k="Block" v={<Link to={to('/block/' + r.height)}>{r.height}</Link>} />
        <Card k="Gas used / wanted" v={r.gas_used + ' / ' + r.gas_wanted} />
        <Card k="Time" v={r.timestamp} />
      </div>
      <h2>Messages</h2>
      <pre>{JSON.stringify(r.tx?.body?.messages, null, 2)}</pre>
      {r.tx?.body?.memo && <><h2>Memo</h2><pre>{r.tx.body.memo}</pre></>}
      {r.code !== 0 && <><h2>Error log</h2><pre>{r.raw_log}</pre></>}
    </>)}</Load>
  );
}

export function Validators() {
  const { chain } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [statusFilter, setStatusFilter] = useState('active');
  const [valPage, setValPage] = useState(1);
  const validatorQuery = query.trim();

  useEffect(() => {
    setQuery(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    setValPage(1);
  }, [query, chain, statusFilter]);

  const s = useApi(async () => {
    const res = await api('/cosmos/staking/v1beta1/validators?pagination.limit=300');
    return (res?.validators || []).sort((a, b) => (BigInt(b.tokens) > BigInt(a.tokens) ? 1 : -1));
  }, [chain]);

  return (
    <Load s={s}>{allVals => {
      const bondedVals = allVals.filter(x => x.status === 'BOND_STATUS_BONDED' && !x.jailed);
      const total = bondedVals.reduce((t, x) => t + BigInt(x.tokens), 0n) || 1n;
      const maxTokens = bondedVals.length ? BigInt(bondedVals[0].tokens) : 0n;
      const rankByAddress = new Map(bondedVals.map((validator, index) => [validator.operator_address, index + 1]));

      const byStatus = allVals.filter(x => {
        if (statusFilter === 'active') return x.status === 'BOND_STATUS_BONDED' && !x.jailed;
        if (statusFilter === 'inactive') return x.status !== 'BOND_STATUS_BONDED' && !x.jailed;
        if (statusFilter === 'jailed') return Boolean(x.jailed);
        return true;
      });

      const filteredValidators = validatorQuery
        ? byStatus.filter(validator => {
          const moniker = validator.description?.moniker || '';
          return `${moniker} ${validator.operator_address}`.toLowerCase().includes(validatorQuery.toLowerCase());
        })
        : byStatus;
      const totalValPages = Math.max(1, Math.ceil(filteredValidators.length / VALIDATORS_PER_PAGE));
      const safeValPage = Math.min(valPage, totalValPages);
      const pagedValidators = filteredValidators.slice(
        (safeValPage - 1) * VALIDATORS_PER_PAGE,
        safeValPage * VALIDATORS_PER_PAGE,
      );

      return (<>
        <div className="gov-head" style={{ alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Validators ({filteredValidators.length})</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Compare commission, delegations, status, and voting power. Click any validator for full details &amp; delegators.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to={to('/uptime')} className="status-tile-card" title="View live validator block signatures">
              <span className="status-signal-bars" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="status-tile-copy">
                <strong>Uptime</strong>
                <small>Live commit signatures</small>
              </span>
            </Link>
            <Link to={to('/calculator')} className="stake-btn ghost" style={{ textDecoration: 'none' }}>Staking Calculator →</Link>
          </div>
        </div>

        <div className="val-toolbar">
          <input
            type="search"
            className="val-filter-input"
            placeholder="Search by validator name or valoper address..."
            aria-label="Filter validators"
            value={query}
            onChange={event => {
              const value = event.target.value;
              setQuery(value);
              setSearchParams(value ? { q: value } : {}, { replace: true });
            }}
          />
          <select
            className="gov-select"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            aria-label="Filter validator status"
          >
            <option value="active">Active ({bondedVals.length})</option>
            <option value="inactive">Inactive ({allVals.filter(x => x.status !== 'BOND_STATUS_BONDED' && !x.jailed).length})</option>
            <option value="jailed">Jailed ({allVals.filter(x => x.jailed).length})</option>
            <option value="all">All ({allVals.length})</option>
          </select>
        </div>
        {validatorQuery && <p className="muted">Search results for “{validatorQuery}”</p>}

        {filteredValidators.length > 0 ? (
          <>
            <Table
              head={['#', 'Name', 'Commission', 'Max Commission', 'Status', 'Delegations', 'Power']}
              rows={pagedValidators.map(x => {
                const isActive = x.status === 'BOND_STATUS_BONDED' && !x.jailed;
                const pct = isActive ? Number((BigInt(x.tokens) * 10000n) / total) / 100 : 0;
                const barPct = isActive && maxTokens > 0n ? Number((BigInt(x.tokens) * 10000n) / maxTokens) / 100 : 0;
                const moniker = x.description?.moniker || 'Unnamed Validator';
                const identity = x.description?.identity || '';
                const rank = rankByAddress.get(x.operator_address);
                const rate = Number(x.commission?.commission_rates?.rate || 0) * 100;
                const maxRate = Number(x.commission?.commission_rates?.max_rate || 0) * 100;

                return [
                  <span key="rk" className="val-rank">{rank ? `#${rank}` : '—'}</span>,
                  <Link key="nm" to={to('/validators/' + x.operator_address)} className="val-cell" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <ValidatorAvatar
                      moniker={moniker}
                      identity={identity}
                      customSrc={getValidatorLogo(x)}
                      size={36}
                    />
                    <div className="val-meta">
                      <span className="val-name" style={{ color: 'var(--ac)' }}>{moniker}</span>
                      <code className="val-addr">{short(x.operator_address, 12)}</code>
                    </div>
                  </Link>,
                  <span key="cm" className="val-comm">{rate.toFixed(2)}%</span>,
                  <span key="mc" className="muted">{maxRate.toFixed(2)}%</span>,
                  x.jailed
                    ? <span key="st" className="pill bad">Jailed</span>
                    : isActive
                      ? <span key="st" className="pill ok">Active</span>
                      : <span key="st" className="pill">Inactive</span>,
                  <span key="dl" title={`${fmt(x.tokens)} ${C.display}`}>{fmtCompact(x.tokens)}</span>,
                  <div key="pw" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="val-share">{pct.toFixed(2)}%</span>
                    <div className="bar" style={{ width: 64 }}><i style={{ width: barPct + '%' }} /></div>
                  </div>,
                ];
              })}
            />
            {totalValPages > 1 && (
              <div className="val-uptime-pager">
                <button
                  type="button"
                  className="val-page-btn"
                  onClick={() => setValPage(page => Math.max(1, page - 1))}
                  disabled={safeValPage <= 1}
                >
                  ← Prev
                </button>
                <span className="val-page-info">
                  Page <strong>{safeValPage}</strong> of <strong>{totalValPages}</strong> ({filteredValidators.length} validators)
                </span>
                <button
                  type="button"
                  className="val-page-btn"
                  onClick={() => setValPage(page => Math.min(totalValPages, page + 1))}
                  disabled={safeValPage >= totalValPages}
                >
                  Next →
                </button>
              </div>
            )}
          </>
        ) : <p className="muted">No validators match “{validatorQuery}”.</p>}

        <div className="card" style={{ padding: 20, marginTop: 22 }}>
          <h4 style={{ margin: '0 0 6px' }}>What does validator commission mean?</h4>
          <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
            Commission is a percentage of staking rewards retained by the validator, not a fee on your delegated principal. Compare the current rate with its maximum and maximum daily change. Use the staking calculator to model rewards after commission.
          </p>
          <h4 style={{ margin: '0 0 6px' }}>Does active status guarantee reliability?</h4>
          <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
            Active status means the validator is in the current consensus set. It is not a lifetime uptime score or a guarantee against future downtime or slashing. A jailed or inactive validator generally does not earn ordinary block rewards until it returns to the active set.
          </p>
          <h4 style={{ margin: '0 0 6px' }}>Why compare voting power?</h4>
          <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
            Voting power shows the share of consensus stake delegated to a validator. Consider concentration as well as price, operator transparency and governance participation. A low commission alone does not establish quality or safety.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
            <Link to={to('/calculator')}>Staking calculator</Link>
            <span>·</span>
            <Link to={to('/uptime')}>Validator uptime</Link>
            <span>·</span>
            <Link to={to('/staking')}>Delegate / Stake</Link>
            <span>·</span>
            <Link to={to('/parameters')}>Network parameters</Link>
          </div>
        </div>
      </>);
    }}</Load>
  );
}

export function Uptime() {
  const { chain } = useParams();
  const [query, setQuery] = useState('');
  const [uptimePage, setUptimePage] = useState(1);
  const [uptimeRefresh, setUptimeRefresh] = useState(0);
  const [uptimeLoading, setUptimeLoading] = useState(false);
  const [uptimeRows, setUptimeRows] = useState([]);
  const [uptimeError, setUptimeError] = useState('');
  const [uptimeBlockCount, setUptimeBlockCount] = useState(0);
  const validatorQuery = query.trim();

  useEffect(() => {
    setUptimePage(1);
  }, [query, chain]);

  const s = useApi(async () => (await api(BONDED)).validators.sort((a, b) => (BigInt(b.tokens) > BigInt(a.tokens) ? 1 : -1)), [chain]);
  const validators = s.data || [];

  const loadValidatorUptime = () => setUptimeRefresh(value => value + 1);

  useEffect(() => {
    if (!validators.length) return undefined;

    const controller = new AbortController();
    const { signal } = controller;
    setUptimeLoading(true);
    setUptimeError('');
    setUptimeRows([]);
    setUptimeBlockCount(0);

    const readRpc = async path => {
      const response = await fetchWithFallback(C, 'rpc', path, { signal });
      if (!response.ok) throw new Error(`RPC request failed (HTTP ${response.status}): ${path}`);
      const payload = await response.json();
      if (payload.error) throw new Error(payload.error.message || `RPC request failed: ${path}`);
      if (!payload.result) throw new Error(`RPC returned no data: ${path}`);
      return payload.result;
    };

    const readValidatorSet = async height => {
      const pageSize = 100;
      const result = [];
      let total = null;
      for (let page = 1; page <= 100; page += 1) {
        const pageResult = await readRpc(`/validators?height=${height}&page=${page}&per_page=${pageSize}`);
        if (!Array.isArray(pageResult.validators)) {
          throw new Error(`RPC returned an invalid validator set at height ${height}`);
        }
        result.push(...pageResult.validators);
        const pageTotal = pageResult.total == null ? null : Number(pageResult.total);
        if (pageTotal !== null && Number.isFinite(pageTotal)) total = pageTotal;
        if (result.length >= (total ?? Number.POSITIVE_INFINITY)) break;
        if (!pageResult.validators.length || pageResult.validators.length < pageSize) {
          if (total !== null && result.length < total) {
            throw new Error(`RPC returned an incomplete validator set at height ${height}`);
          }
          break;
        }
      }
      if (!result.length || (total !== null && result.length < total)) {
        throw new Error(`RPC returned an incomplete validator set at height ${height}`);
      }
      return result;
    };

    const load = async () => {
      const status = await readRpc('/status');
      const latestHeight = Number(status.sync_info?.latest_block_height || 0);
      if (!Number.isSafeInteger(latestHeight) || latestHeight < 1) {
        throw new Error('RPC did not provide a valid latest block height');
      }

      const consensusAddresses = await Promise.all(validators.map(consensusAddressFromValidator));
      if (consensusAddresses.every(address => !address)) {
        throw new Error('Validator consensus public keys are unavailable from the LCD');
      }

      const sampleCount = Math.min(40, latestHeight);
      const startHeight = latestHeight - sampleCount + 1;
      const heights = Array.from({ length: sampleCount }, (_, index) => startHeight + index);
      const samples = [];

      for (let offset = 0; offset < heights.length; offset += 4) {
        const batch = await Promise.all(heights.slice(offset, offset + 4).map(async height => {
          const [commit, validatorSet] = await Promise.all([
            readRpc(`/commit?height=${height}`),
            readValidatorSet(height),
          ]);
          const signatures = commit.signed_header?.commit?.signatures;
          if (!Array.isArray(signatures) || signatures.length !== validatorSet.length) {
            throw new Error(`RPC returned incomplete commit signatures at height ${height}`);
          }
          return { height, validatorSet, signatures };
        }));
        samples.push(...batch);
      }

      const rows = validators.map((validator, index) => {
        const consensusAddress = consensusAddresses[index];
        const bars = samples.map(({ height, validatorSet, signatures }) => {
          const validatorIndex = consensusAddress
            ? validatorSet.findIndex(item => item.address?.toUpperCase() === consensusAddress)
            : -1;
          const signature = validatorIndex >= 0 ? signatures[validatorIndex] : null;
          const flag = signature?.block_id_flag;
          const numericFlag = Number(flag);
          const state = numericFlag === 1 || flag === 'BLOCK_ID_FLAG_ABSENT'
            ? 'miss'
            : numericFlag === 2 || numericFlag === 3 || flag === 'BLOCK_ID_FLAG_COMMIT'
              || flag === 'BLOCK_ID_FLAG_NIL' || Boolean(signature?.signature)
              ? 'ok'
              : 'unknown';
          return { height, state };
        });
        const knownBars = bars.filter(bar => bar.state !== 'unknown');
        const signedBars = knownBars.filter(bar => bar.state === 'ok').length;
        const moniker = validator.description?.moniker || 'Unnamed Validator';

        return {
          validator,
          moniker,
          operatorAddress: validator.operator_address || '',
          uptimePct: knownBars.length ? ((signedBars / knownBars.length) * 100).toFixed(2) : null,
          bars,
        };
      });

      setUptimeRows(rows);
      setUptimeBlockCount(sampleCount);
    };

    load()
      .catch(error => {
        if (error?.name !== 'AbortError') {
          setUptimeRows([]);
          setUptimeError(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (!signal.aborted) setUptimeLoading(false);
      });

    return () => controller.abort();
  }, [validators, chain, uptimeRefresh]);

  return (
    <Load s={s}>{v => {
      const filteredUptime = uptimeRows.filter(row =>
        !validatorQuery || `${row.moniker} ${row.operatorAddress}`.toLowerCase().includes(validatorQuery.toLowerCase()),
      );
      const totalUptimePages = Math.max(1, Math.ceil(filteredUptime.length / UPTIME_PER_PAGE));
      const safeUptimePage = Math.min(uptimePage, totalUptimePages);
      const pagedUptime = filteredUptime.slice(
        (safeUptimePage - 1) * UPTIME_PER_PAGE,
        safeUptimePage * UPTIME_PER_PAGE,
      );

      const validPcts = uptimeRows
        .map(row => (row.uptimePct === null ? null : Number(row.uptimePct)))
        .filter(n => n !== null && Number.isFinite(n));
      const avgSigningPct = validPcts.length
        ? validPcts.reduce((sum, n) => sum + n, 0) / validPcts.length
        : null;
      const signedEveryCount = validPcts.filter(n => n >= 99.99).length;
      const missedSomeCount = validPcts.filter(n => n < 99.99).length;
      const gaugeAngle = avgSigningPct === null ? 0 : -90 + (Math.max(0, Math.min(100, avgSigningPct)) / 100) * 180;

      return (<>
        <div className="gov-head" style={{ alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0 }}>Validator Uptime — {C.name} ({v.length} active)</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Live commit signatures across recent blocks. Click any validator to inspect details.
            </p>
          </div>
          <Link to={to('/validators')} className="stake-btn ghost" style={{ textDecoration: 'none' }}>← All Validators</Link>
        </div>

        <div className="uptime-hero">
          <div className="uptime-gauge-box">
            <svg
              viewBox="0 0 220 120"
              role="img"
              aria-label={`Network signing gauge ${avgSigningPct === null ? 'loading' : `${avgSigningPct.toFixed(2)}%`}`}
              style={{ width: 120, height: 'auto', overflow: 'visible', display: 'block', flexShrink: 0 }}
            >
              <path d="M 22 108 A 88 88 0 0 1 42 52" fill="none" stroke="#ef4444" strokeWidth="26" />
              <path d="M 45 48 A 88 88 0 0 1 82 24" fill="none" stroke="#f97316" strokeWidth="26" />
              <path d="M 87 22 A 88 88 0 0 1 133 22" fill="none" stroke="#eab308" strokeWidth="26" />
              <path d="M 138 24 A 88 88 0 0 1 175 48" fill="none" stroke="#84cc16" strokeWidth="26" />
              <path d="M 178 52 A 88 88 0 0 1 198 108" fill="none" stroke="#22c55e" strokeWidth="26" />
              <g transform={`translate(110, 108) rotate(${gaugeAngle.toFixed(1)})`} style={{ transition: 'transform 0.6s ease' }}>
                <line x1="0" y1="0" x2="0" y2="-66" stroke="#f8fafc" strokeWidth="4" strokeLinecap="round" />
                <circle cx="0" cy="0" r="8" fill="#f8fafc" stroke="#08162b" strokeWidth="2.5" />
              </g>
            </svg>
            <div className="uptime-gauge-meta">
              <div className="uptime-gauge-pct">
                {avgSigningPct === null ? '—' : `${avgSigningPct.toFixed(2)}%`}
              </div>
              <div className="uptime-gauge-label">Network Signing</div>
              <span className="muted" style={{ fontSize: 11.5 }}>
                Last {uptimeBlockCount || 40} blocks
              </span>
            </div>
          </div>

          <div className="uptime-hero-kpis">
            <div className="uptime-kpi">
              <b>{v.length}</b>
              <span>Active validators</span>
            </div>
            <div className="uptime-kpi">
              <b style={{ color: '#22c55e' }}>{validPcts.length ? signedEveryCount : '—'}</b>
              <span>Signed every block</span>
            </div>
            <div className="uptime-kpi">
              <b style={{ color: missedSomeCount > 0 ? '#f59e0b' : 'var(--tx)' }}>
                {validPcts.length ? missedSomeCount : '—'}
              </b>
              <span>Missed at least one</span>
            </div>
          </div>
        </div>

        <div className="val-toolbar">
          <input
            type="search"
            className="val-filter-input"
            placeholder="Filter by validator name or address"
            aria-label="Filter validators"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="val-refresh-btn"
            onClick={loadValidatorUptime}
            disabled={uptimeLoading}
          >
            {uptimeLoading ? 'Refreshing…' : 'Refresh Uptime'}
          </button>
        </div>

        <section className="val-uptime-panel">
          <div className="val-uptime-head">
            <div>
              <h3 className="val-uptime-title">Network Validator Uptime</h3>
              <p className="val-uptime-sub">
                Recent commit signatures across up to {uptimeBlockCount || 40} blocks. Showing {pagedUptime.length} of {filteredUptime.length} validators (Page {safeUptimePage} of {totalUptimePages}).
              </p>
            </div>
          </div>
          {uptimeError && <p className="err" role="alert">Could not load validator uptime: {uptimeError}</p>}
          {uptimeLoading && <p className="muted" role="status">Loading recent block signatures…</p>}
          {!uptimeLoading && !uptimeError && !uptimeRows.length && <p className="muted">No uptime data available.</p>}
          {pagedUptime.length > 0 && (
            <div className="val-uptime-list">
              {pagedUptime.map((row, index) => (
                <div key={row.operatorAddress || `${row.moniker}-${index}`} className="val-uptime-row">
                  <div className="val-uptime-left">
                    <ValidatorAvatar
                      moniker={row.moniker}
                      identity={row.validator.description?.identity || ''}
                      customSrc={getValidatorLogo(row.validator)}
                      size={40}
                    />
                    <div>
                      <Link to={to('/validators/' + row.operatorAddress)} className="val-uptime-name" style={{ color: 'var(--ac)', textDecoration: 'none' }}>
                        {row.moniker}
                      </Link>
                      <div className="val-uptime-pct">
                        {row.uptimePct === null ? 'Uptime unavailable' : `${row.uptimePct}% Uptime`}
                      </div>
                    </div>
                  </div>
                  <div className="val-uptime-bars" aria-label={`Recent uptime for ${row.moniker}`}>
                    {row.bars.map(bar => (
                      <span
                        key={bar.height}
                        className={`val-bar-pill is-${bar.state}`}
                        title={`Block ${bar.height}: ${bar.state}`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {totalUptimePages > 1 && (
            <div className="val-uptime-pager">
              <button
                type="button"
                className="val-page-btn"
                onClick={() => setUptimePage(page => Math.max(1, page - 1))}
                disabled={safeUptimePage <= 1}
              >
                ← Prev
              </button>
              <span className="val-page-info">
                Page <strong>{safeUptimePage}</strong> of <strong>{totalUptimePages}</strong>
              </span>
              <button
                type="button"
                className="val-page-btn"
                onClick={() => setUptimePage(page => Math.min(totalUptimePages, page + 1))}
                disabled={safeUptimePage >= totalUptimePages}
              >
                Next →
              </button>
            </div>
          )}
          {!uptimeLoading && !uptimeError && uptimeRows.length > 0 && !filteredUptime.length && (
            <p className="muted">No validators match “{validatorQuery}”.</p>
          )}
        </section>
      </>);
    }}</Load>
  );
}

export function ValidatorDetail() {
  const { chain, valoper } = useParams();
  const [delPage, setDelPage] = useState(1);

  useEffect(() => {
    setDelPage(1);
  }, [valoper, chain]);

  const s = useApi(async () => {
    need(valoper, /^[a-z0-9]{20,100}$/);
    const [valRes, bondedRes, slashParamsRes, delRes] = await Promise.all([
      api(`/cosmos/staking/v1beta1/validators/${valoper}`),
      api(BONDED).catch(() => ({ validators: [] })),
      api('/cosmos/slashing/v1beta1/params').catch(() => ({ params: {} })),
      api(`/cosmos/staking/v1beta1/validators/${valoper}/delegations?pagination.limit=100`).catch(() => ({ delegation_responses: [] })),
    ]);

    const val = valRes?.validator;
    if (!val) throw new Error('Validator not found');

    const bonded = (bondedRes?.validators || []).sort((a, b) => (BigInt(b.tokens) > BigInt(a.tokens) ? 1 : -1));
    const rankIdx = bonded.findIndex(x => x.operator_address === valoper);
    const totalBonded = bonded.reduce((t, x) => t + BigInt(x.tokens), 0n) || 1n;

    const consHex = await consensusAddressFromValidator(val).catch(() => '');
    const valcons = consHex ? hexToBech32(consHex, `${C.prefix}valcons`) : '';
    const signRes = valcons ? await api(`/cosmos/slashing/v1beta1/signing_infos/${valcons}`).catch(() => null) : null;

    const selfAddr = valoperToAccount(valoper, C.prefix);
    const delegations = (delRes?.delegation_responses || []).sort((a, b) =>
      BigInt(b.balance?.amount || 0) > BigInt(a.balance?.amount || 0) ? 1 : -1,
    );
    const selfDel = delegations.find(d => d.delegation?.delegator_address === selfAddr)?.balance?.amount || '0';

    return {
      val,
      rank: rankIdx >= 0 ? rankIdx + 1 : null,
      totalBonded,
      windowBlocks: Number(slashParamsRes?.params?.signed_blocks_window || 100),
      missedBlocks: Number(signRes?.val_signing_info?.missed_blocks_counter || 0),
      selfAddr,
      selfDel,
      delegations,
    };
  }, [chain, valoper]);

  return (
    <Load s={s}>{({ val, rank, totalBonded, windowBlocks, missedBlocks, selfAddr, selfDel, delegations }) => {
      const moniker = val.description?.moniker || 'Unnamed Validator';
      const isActive = val.status === 'BOND_STATUS_BONDED' && !val.jailed;
      const powerPct = isActive ? (Number((BigInt(val.tokens) * 10000n) / totalBonded) / 100).toFixed(2) : '0.00';
      const commRate = (Number(val.commission?.commission_rates?.rate || 0) * 100).toFixed(2);
      const maxRate = (Number(val.commission?.commission_rates?.max_rate || 0) * 100).toFixed(2);
      const maxChange = (Number(val.commission?.commission_rates?.max_change_rate || 0) * 100).toFixed(2);
      const signingPct = windowBlocks > 0
        ? Math.max(0, Math.min(100, ((windowBlocks - missedBlocks) / windowBlocks) * 100)).toFixed(2)
        : '100.00';
      const website = val.description?.website || '';
      const safeWebsite = website && !/^https?:\/\//i.test(website) ? `https://${website}` : website;

      const delPageSize = 20;
      const totalDelPages = Math.max(1, Math.ceil(delegations.length / delPageSize));
      const safeDelPage = Math.min(delPage, totalDelPages);
      const pagedDels = delegations.slice((safeDelPage - 1) * delPageSize, safeDelPage * delPageSize);

      return (<>
        <div className="crumbs" style={{ marginBottom: 14 }}>
          <Link to={to('/validators')}>Validators</Link> / <span>{moniker}</span>
        </div>

        <div className="card" style={{ padding: 22, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <ValidatorAvatar moniker={moniker} identity={val.description?.identity || ''} customSrc={getValidatorLogo(val)} size={48} />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0 }}>{moniker}</h2>
                  {val.jailed ? <Pill ok={false} label="Jailed" /> : isActive ? <Pill ok label="Active" /> : <span className="pill">Inactive</span>}
                </div>
                {val.description?.details && <p className="muted" style={{ margin: '6px 0 0', fontSize: 13 }}>{val.description.details}</p>}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link to={to('/staking')} className="btn" style={{ textDecoration: 'none' }}>Delegate</Link>
              <Link to={to(`/calculator?val=${encodeURIComponent(valoper)}`)} className="stake-btn ghost" style={{ textDecoration: 'none' }}>Calculator</Link>
            </div>
          </div>

          <div className="kv">
            <div>Validator Address</div>
            <div className="mono">{valoper} <Copy text={valoper} /></div>
            <div>Address</div>
            <div className="mono">
              {selfAddr ? <><Link to={to('/account/' + selfAddr)}>{selfAddr}</Link> <Copy text={selfAddr} /></> : '—'}
            </div>
            <div>Rank</div>
            <div className="mono">{rank ? `#${rank}` : '—'}</div>
            <div>Website</div>
            <div>
              {safeWebsite ? <a href={safeWebsite} target="_blank" rel="noopener noreferrer">{website}</a> : '—'}
            </div>
            <div>Commission</div>
            <div className="mono">{commRate}% (Max {maxRate}% · Max change {maxChange}%/day)</div>
            <div>Total Delegations</div>
            <div className="mono">{fmt(val.tokens)} {C.display} ({powerPct}% voting power)</div>
            {val.description?.security_contact && (
              <>
                <div>Security Contact</div>
                <div className="mono">{val.description.security_contact}</div>
              </>
            )}
          </div>
        </div>

        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Signing activity</h3>
            <Link to={to('/uptime')} style={{ fontSize: 13 }}>View live block signatures →</Link>
          </div>
          <div className="cards gov-stats">
            <Card k="Signing Performance" v={`${signingPct}%`} hint={`${windowBlocks} observed signing window`} />
            <Card k="Missed Blocks" v={missedBlocks} hint={`Configured window: ${windowBlocks} blocks`} />
            <Card k="Status" v={val.jailed ? 'Jailed' : 'Not jailed'} hint="Rolling window; resets can occur after jailing" />
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          <h3 style={{ margin: '0 0 6px' }}>Delegators ({delegations.length})</h3>
          <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
            Self-delegation: <strong>{fmt(selfDel)} {C.display}</strong>
          </p>
          <Table
            head={['Delegator', `Delegated amount (${C.display})`]}
            rows={pagedDels.map(d => [
              <span key="da" className="mono">
                <Link to={to('/account/' + d.delegation.delegator_address)}>{d.delegation.delegator_address}</Link>
              </span>,
              <span key="am" className="mono">{fmt(d.balance?.amount || 0)} {C.display}</span>,
            ])}
            empty="No delegators found."
          />
          {totalDelPages > 1 && (
            <div className="val-uptime-pager">
              <button type="button" className="val-page-btn" onClick={() => setDelPage(p => Math.max(1, p - 1))} disabled={safeDelPage <= 1}>← Prev</button>
              <span className="val-page-info">Page <strong>{safeDelPage}</strong> of <strong>{totalDelPages}</strong></span>
              <button type="button" className="val-page-btn" onClick={() => setDelPage(p => Math.min(totalDelPages, p + 1))} disabled={safeDelPage >= totalDelPages}>Next →</button>
            </div>
          )}
        </div>
      </>);
    }}</Load>
  );
}

export function Account() {
  const { chain, addr } = useParams();
  const [txFilter, setTxFilter] = useState('all');
  const [delPage, setDelPage] = useState(1);

  useEffect(() => {
    setTxFilter('all');
    setDelPage(1);
  }, [addr, chain]);

  const s = useApi(async () => {
    need(addr, /^[a-z0-9]{20,100}$/);
    const [b, d, rew, unb, valsRes, infRes, poolRes, supRes, distRes, txSendRes, txRecvRes] = await Promise.all([
      api('/cosmos/bank/v1beta1/balances/' + addr),
      api('/cosmos/staking/v1beta1/delegations/' + addr).catch(() => ({ delegation_responses: [] })),
      api(`/cosmos/distribution/v1beta1/delegators/${addr}/rewards`).catch(() => ({ total: [] })),
      api(`/cosmos/staking/v1beta1/delegators/${addr}/unbonding_delegations`).catch(() => ({ unbonding_responses: [] })),
      api(BONDED).catch(() => ({ validators: [] })),
      api('/cosmos/mint/v1beta1/inflation').catch(() => null),
      api('/cosmos/staking/v1beta1/pool').catch(() => null),
      api(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(C.denom)}`).catch(() => null),
      api('/cosmos/distribution/v1beta1/params').catch(() => null),
      api(`/cosmos/tx/v1beta1/txs?events=${encodeURIComponent(`message.sender='${addr}'`)}&order_by=ORDER_BY_DESC&pagination.limit=20`).catch(() => ({ tx_responses: [] })),
      api(`/cosmos/tx/v1beta1/txs?events=${encodeURIComponent(`transfer.recipient='${addr}'`)}&order_by=ORDER_BY_DESC&pagination.limit=20`).catch(() => ({ tx_responses: [] })),
    ]);

    const balances = b.balances || [];
    let traces = [];
    if (balances.some(x => x.denom.startsWith('ibc/'))) {
      try {
        const res = await api('/ibc/apps/transfer/v1/denom_traces?pagination.limit=1000');
        traces = res?.denom_traces || [];
      } catch {
        try {
          const v2 = await api('/ibc/apps/transfer/v1/denoms?pagination.limit=1000');
          traces = (v2?.denoms || []).map(d => ({
            base_denom: d.base,
            path: (d.trace || []).map(h => `${h.port_id}/${h.channel_id}`).join('/'),
          }));
        } catch {
          traces = [];
        }
      }
    }
    const traceDenoms = new Map(await Promise.all(traces.map(async t => [
      await ibcDenom(`${t.path}/${t.base_denom}`), t.base_denom,
    ])));

    const valMap = new Map((valsRes?.validators || []).map(v => [v.operator_address, v]));
    const delegations = (d.delegation_responses || []).sort((a, b) =>
      BigInt(b.balance?.amount || 0) > BigInt(a.balance?.amount || 0) ? 1 : -1,
    );

    const availableRaw = BigInt(balances.find(x => x.denom === C.denom)?.amount || 0);
    const delegatedRaw = delegations.reduce((t, x) => t + BigInt(x.balance?.amount || 0), 0n);
    const rewardEntry = (rew?.total || []).find(x => x.denom === C.denom);
    const rewardRaw = rewardEntry ? BigInt(String(rewardEntry.amount).split('.')[0] || 0) : 0n;
    const unbondingRaw = (unb?.unbonding_responses || []).reduce(
      (t, u) => t + (u.entries || []).reduce((s2, e) => s2 + BigInt(e.balance || 0), 0n),
      0n,
    );

    const inflation = Number(infRes?.inflation || 0);
    const bondedTokens = Number(poolRes?.pool?.bonded_tokens || 0);
    const totalSupply = Number(supRes?.amount?.amount || 0);
    const commTax = Number(distRes?.params?.community_tax || 0);
    const networkApr = inflation > 0 && bondedTokens > 0 && totalSupply > 0
      ? inflation * (1 - commTax) * (totalSupply / bondedTokens)
      : 0;

    let weightedAprSum = 0;
    const dec = 10 ** (C.decimals ?? 6);
    for (const del of delegations) {
      const amt = Number(del.balance?.amount || 0) / dec;
      const v = valMap.get(del.delegation.validator_address);
      const comm = Number(v?.commission?.commission_rates?.rate || 0);
      weightedAprSum += amt * networkApr * (1 - comm);
    }
    const delegatedNum = Number(delegatedRaw) / dec;
    const effectiveApr = delegatedNum > 0 ? weightedAprSum / delegatedNum : networkApr;

    const txSeen = new Map();
    for (const tx of [...(txSendRes?.tx_responses || []), ...(txRecvRes?.tx_responses || [])]) {
      if (tx?.txhash && !txSeen.has(tx.txhash)) txSeen.set(tx.txhash, tx);
    }
    const txs = [...txSeen.values()].sort((a, b) => Number(b.height || 0) - Number(a.height || 0));

    return {
      b: balances.map(x => {
        const baseDenom = traceDenoms.get(x.denom);
        const asset = C.assets?.find(a => a.denom === baseDenom || a.denom === x.denom);
        return { ...x, display: asset?.display || baseDenom || x.denom };
      }),
      d: delegations,
      valMap,
      availableRaw,
      delegatedRaw,
      rewardRaw,
      unbondingRaw,
      totalRaw: availableRaw + delegatedRaw + rewardRaw + unbondingRaw,
      effectiveApr,
      estYear: weightedAprSum,
      txs,
    };
  }, [chain, addr]);

  return (
    <Load s={s}>{({ b, d, valMap, availableRaw, delegatedRaw, rewardRaw, unbondingRaw, totalRaw, effectiveApr, estYear, txs }) => {
      const dec = 10 ** (C.decimals ?? 6);
      const delPageSize = 10;
      const totalDelPages = Math.max(1, Math.ceil(d.length / delPageSize));
      const safeDelPage = Math.min(delPage, totalDelPages);
      const pagedDels = d.slice((safeDelPage - 1) * delPageSize, safeDelPage * delPageSize);

      const filteredTxs = txs.filter(tx => {
        if (txFilter === 'all') return true;
        const evs = tx.events || [];
        const isRecv = evs.some(e => e.type === 'transfer' && (e.attributes || []).some(a => a.key === 'recipient' && a.value === addr));
        const isSend = evs.some(e => e.type === 'message' && (e.attributes || []).some(a => a.key === 'sender' && a.value === addr));
        return txFilter === 'send' ? isSend : isRecv;
      });

      const delegatedNum = (Number(delegatedRaw) / dec).toFixed(2);

      return (<>
        <div className="crumbs" style={{ marginBottom: 10 }}>
          <Link to={to('/')}>{C.name}</Link> / <span>Accounts</span> / <span>{short(addr, 12)}</span>
        </div>

        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
          <h2 style={{ margin: '0 0 6px' }}>{C.name} Account</h2>
          <p className="mono" style={{ margin: 0, wordBreak: 'break-all' }}>{addr} <Copy text={addr} /></p>
        </div>

        <div className="cards" style={{ marginBottom: 16 }}>
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Holdings</h3>
            <div className="kv">
              <div>Available</div><div className="mono">{fmt(availableRaw)} {C.display}</div>
              <div>Delegated</div><div className="mono">{fmt(delegatedRaw)} {C.display}</div>
              <div>Reward</div><div className="mono">{fmt(rewardRaw)} {C.display}</div>
              <div>Unbonding</div><div className="mono">{fmt(unbondingRaw)} {C.display}</div>
              <div><strong>Total {C.display}</strong></div><div className="mono"><strong>{fmt(totalRaw)} {C.display}</strong></div>
            </div>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Estimated Reward Rate</h3>
            <div className="kv">
              <div>Per Day</div><div className="mono">{(estYear / 365).toFixed(6)} {C.display}</div>
              <div>Per Month</div><div className="mono">{(estYear / 12).toFixed(6)} {C.display}</div>
              <div>Per Year</div><div className="mono">{estYear.toFixed(6)} {C.display}</div>
              <div>APR</div><div className="mono">{(effectiveApr * 100).toFixed(2)}%</div>
            </div>
            <div style={{ marginTop: 14 }}>
              <Link to={to(`/calculator?amount=${delegatedNum}`)} style={{ fontSize: 13 }}>View in Calculator →</Link>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 12px' }}>Assets ({b.length})</h3>
          <Table
            head={['Asset', 'Amount']}
            rows={b.map(x => [
              x.denom === C.denom ? <><LogoOrText logo={C.logo} label="" size={18} /> {C.display}</> : (x.display || short(x.denom, 14)),
              <span className="mono">{fmt(x.amount)}</span>,
            ])}
            empty="No assets found."
          />
        </div>

        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 12px' }}>Delegations ({d.length})</h3>
          <Table
            head={['Validator', `Staked (${C.display})`, '% of Holdings Allocated']}
            rows={pagedDels.map(x => {
              const v = valMap.get(x.delegation.validator_address);
              const moniker = v?.description?.moniker || short(x.delegation.validator_address, 14);
              const alloc = totalRaw > 0n ? (Number((BigInt(x.balance.amount) * 10000n) / totalRaw) / 100).toFixed(2) : '0.00';
              return [
                <Link key="v" to={to('/validators/' + x.delegation.validator_address)} style={{ color: 'var(--ac)', fontWeight: 600 }}>{moniker}</Link>,
                <span key="a" className="mono">{fmt(x.balance.amount)} {C.display}</span>,
                <span key="p" className="mono">{alloc}%</span>,
              ];
            })}
            empty="No active delegations."
          />
          {totalDelPages > 1 && (
            <div className="val-uptime-pager">
              <button type="button" className="val-page-btn" onClick={() => setDelPage(p => Math.max(1, p - 1))} disabled={safeDelPage <= 1}>← Prev</button>
              <span className="val-page-info">Page <strong>{safeDelPage}</strong> of <strong>{totalDelPages}</strong></span>
              <button type="button" className="val-page-btn" onClick={() => setDelPage(p => Math.min(totalDelPages, p + 1))} disabled={safeDelPage >= totalDelPages}>Next →</button>
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Latest Transactions</h3>
            <div className="tabs" style={{ margin: 0 }}>
              <button type="button" className={txFilter === 'all' ? 'on' : ''} onClick={() => setTxFilter('all')}>All</button>
              <button type="button" className={txFilter === 'send' ? 'on' : ''} onClick={() => setTxFilter('send')}>Send</button>
              <button type="button" className={txFilter === 'receive' ? 'on' : ''} onClick={() => setTxFilter('receive')}>Receive</button>
            </div>
          </div>
          <Table
            head={['Status', 'Hash', 'Type', 'Height', 'When']}
            rows={filteredTxs.map(tx => [
              <Pill key="st" ok={tx.code === 0} label={tx.code === 0 ? 'Success' : 'Failed'} />,
              <span key="h" className="mono"><Link to={to('/tx/' + tx.txhash)}>{short(tx.txhash, 10)}</Link> <Copy text={tx.txhash} /></span>,
              <span key="tp" className="tag">{types(tx)[0] || 'Tx'}</span>,
              <Link key="ht" to={to('/block/' + tx.height)} className="mono">{tx.height}</Link>,
              <span key="w" className="muted">{ago(tx.timestamp)}</span>,
            ])}
            empty="No recent transactions found."
          />
        </div>
      </>);
    }}</Load>
  );
}

export function StakingCalculator() {
  const { chain } = useParams();
  const [searchParams] = useSearchParams();
  const [amount, setAmount] = useState(() => searchParams.get('amount') || '1000');
  const [selectedVal, setSelectedVal] = useState(() => searchParams.get('val') || '');
  const [compound, setCompound] = useState('none');

  const s = useApi(async () => {
    const [valsRes, infRes, poolRes, supRes, distRes] = await Promise.all([
      api(BONDED).catch(() => ({ validators: [] })),
      api('/cosmos/mint/v1beta1/inflation').catch(() => null),
      api('/cosmos/staking/v1beta1/pool').catch(() => null),
      api(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(C.denom)}`).catch(() => null),
      api('/cosmos/distribution/v1beta1/params').catch(() => null),
    ]);
    const validators = (valsRes?.validators || []).sort((a, b) => (BigInt(b.tokens) > BigInt(a.tokens) ? 1 : -1));
    let inflation = Number(infRes?.inflation || 0);
    const bondedTokens = Number(poolRes?.pool?.bonded_tokens || 0);
    const totalSupply = Number(supRes?.amount?.amount || 0);
    const commTax = Number(distRes?.params?.community_tax || 0);
    let networkApr = inflation > 0 && bondedTokens > 0 && totalSupply > 0
      ? inflation * (1 - commTax) * (totalSupply / bondedTokens)
      : 0;

    if (networkApr === 0 && bondedTokens > 0) {
      const [epRes, mpRes] = await Promise.all([
        api('/osmosis/mint/v1beta1/epoch_provisions').catch(() => null),
        api('/osmosis/mint/v1beta1/params').catch(() => null),
      ]);
      const epochProv = Number(epRes?.epoch_provisions || 0);
      const stakingProp = Number(mpRes?.params?.distribution_proportions?.staking || 0);
      if (epochProv > 0 && stakingProp > 0) {
        const annualStakingMint = epochProv * 365 * stakingProp;
        networkApr = annualStakingMint / bondedTokens;
        if (totalSupply > 0) inflation = (epochProv * 365) / totalSupply;
      }
    }
    return { validators, networkApr, inflation };
  }, [chain]);

  return (
    <Load s={s}>{({ validators, networkApr, inflation }) => {
      const activeVal = validators.find(v => v.operator_address === selectedVal) || validators[0] || null;
      const commission = activeVal ? Number(activeVal.commission?.commission_rates?.rate || 0) : 0.05;
      const effectiveApr = networkApr * (1 - commission);
      const stakeNum = Math.max(0, Number(amount) || 0);

      let yearlyYield = effectiveApr;
      if (compound === 'daily') yearlyYield = Math.pow(1 + effectiveApr / 365, 365) - 1;
      else if (compound === 'weekly') yearlyYield = Math.pow(1 + effectiveApr / 52, 52) - 1;
      else if (compound === 'monthly') yearlyYield = Math.pow(1 + effectiveApr / 12, 12) - 1;

      const estYear = stakeNum * yearlyYield;
      const estMonth = estYear / 12;
      const estDay = estYear / 365;

      return (<>
        <div className="gov-head" style={{ alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0 }}>Staking Rewards Calculator — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Estimate daily, monthly, and yearly {C.display} staking rewards after validator commission.
            </p>
          </div>
          <Link to={to('/validators')} className="stake-btn ghost" style={{ textDecoration: 'none' }}>← Validators</Link>
        </div>

        <div className="cards gov-stats" style={{ marginBottom: 16 }}>
          <Card k="Network Inflation" v={`${(inflation * 100).toFixed(2)}%`} hint="Annual token inflation" />
          <Card k="Network APR" v={`${(networkApr * 100).toFixed(2)}%`} hint="Before validator commission" />
          <Card k="Effective APR" v={`${(effectiveApr * 100).toFixed(2)}%`} hint={`After ${(commission * 100).toFixed(2)}% commission`} />
        </div>

        <div className="card" style={{ padding: 22, marginBottom: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="muted" style={{ fontSize: 13 }}>Stake Amount ({C.display})</span>
              <input
                type="number"
                min="0"
                step="any"
                className="gov-search"
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="muted" style={{ fontSize: 13 }}>Validator (Commission)</span>
              <select
                className="gov-select"
                value={activeVal?.operator_address || ''}
                onChange={e => setSelectedVal(e.target.value)}
              >
                {validators.map(v => (
                  <option key={v.operator_address} value={v.operator_address}>
                    {v.description?.moniker || short(v.operator_address, 10)} ({(Number(v.commission?.commission_rates?.rate || 0) * 100).toFixed(1)}%)
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="muted" style={{ fontSize: 13 }}>Compounding</span>
              <select className="gov-select" value={compound} onChange={e => setCompound(e.target.value)}>
                <option value="none">No compounding (APR)</option>
                <option value="daily">Daily auto-compound (APY)</option>
                <option value="weekly">Weekly auto-compound</option>
                <option value="monthly">Monthly auto-compound</option>
              </select>
            </label>
          </div>
        </div>

        <div className="cards gov-stats">
          <Card k="Estimated Daily" v={`${estDay.toFixed(4)} ${C.display}`} hint="24h reward estimate" />
          <Card k="Estimated Monthly" v={`${estMonth.toFixed(4)} ${C.display}`} hint="30-day reward estimate" />
          <Card k="Estimated Yearly" v={`${estYear.toFixed(4)} ${C.display}`} hint={`Effective APY ${(yearlyYield * 100).toFixed(2)}%`} />
        </div>
      </>);
    }}</Load>
  );
}

const ibcClientCache = new Map();

function IbcCounterparty({ channelId, portId, cpChannel }) {
  const key = `${C.id}:${portId}:${channelId}`;
  const [result, setResult] = useState(() => ({
    key,
    ...(ibcClientCache.get(key) || { chainId: '', error: '' }),
  }));
  const currentResult = result.key === key ? result : { chainId: '', error: '' };

  useEffect(() => {
    let active = true;
    const cached = ibcClientCache.get(key);
    if (cached) {
      setResult({ key, ...cached });
      return () => { active = false; };
    }

    setResult({ key, chainId: '', error: '' });
    if (!channelId || !portId) {
      const missing = { chainId: 'Unknown', error: 'Channel or port ID is missing.' };
      ibcClientCache.set(key, missing);
      setResult({ key, ...missing });
      return () => { active = false; };
    }

    api(`/ibc/core/channel/v1/channels/${encodeURIComponent(channelId)}/ports/${encodeURIComponent(portId)}/client_state`)
      .then(response => {
        const chainId = response?.identified_client_state?.client_state?.chain_id;
        if (!chainId) throw new Error('Client state response did not include a chain ID.');
        const value = { chainId, error: '' };
        ibcClientCache.set(key, value);
        if (active) setResult({ key, ...value });
      })
      .catch(error => {
        const value = {
          chainId: 'Unknown',
          error: error instanceof Error ? error.message : String(error),
        };
        ibcClientCache.set(key, value);
        if (active) setResult({ key, ...value });
      });

    return () => { active = false; };
  }, [key, channelId, portId]);

  return (
    <div className="ibc-cp">
      <b className={currentResult.error ? 'err' : ''} title={currentResult.error || undefined}>
        {currentResult.chainId || '…'}
      </b>
      {currentResult.error && <small className="err">Client lookup failed</small>}
      <code>{cpChannel}</code>
    </div>
  );
}

export function Ibc() {
  const { chain } = useParams();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const s = useApi(async () => {
    const response = await api('/ibc/core/channel/v1/channels?pagination.limit=500');
    return (response.channels || []).slice().sort((a, b) => {
      const first = Number((a.channel_id || '').replace(/\D+/g, '')) || 0;
      const second = Number((b.channel_id || '').replace(/\D+/g, '')) || 0;
      return first - second;
    });
  }, [chain]);

  useEffect(() => {
    setPage(1);
  }, [chain, query, filter, pageSize]);

  return (
    <Load s={s}>{channels => {
      const openCount = channels.filter(channel => channel.state === 'STATE_OPEN').length;
      const transferCount = channels.filter(channel => channel.port_id === 'transfer').length;
      const icaCount = channels.filter(channel => (channel.port_id || '').startsWith('icacontroller')).length;
      const searchTerm = query.trim().toLowerCase();
      const filtered = channels.filter(channel => {
        const state = (channel.state || '').replace('STATE_', '');
        const port = channel.port_id || '';
        const channelId = channel.channel_id || '';
        const counterpartyChannel = channel.counterparty?.channel_id || '';
        const note = String(C.ibcNotes?.[channelId] || '');

        if (filter === 'Open' && state !== 'OPEN') return false;
        if (filter === 'Transfer' && port !== 'transfer') return false;
        if (filter === 'ICA' && !port.startsWith('icacontroller')) return false;
        if (!searchTerm) return true;
        return [channelId, counterpartyChannel, port, state, note]
          .some(value => value.toLowerCase().includes(searchTerm));
      });

      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * pageSize;
      const visible = filtered.slice(start, start + pageSize);
      const stateBadge = rawState => {
        const state = (rawState || '').replace('STATE_', '');
        if (state === 'OPEN') return <span className="pill ok">OPEN</span>;
        if (state === 'CLOSED') return <span className="pill bad">CLOSED</span>;
        return <span className="pill warn">{state || 'UNKNOWN'}</span>;
      };

      return (<>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>IBC Channels — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Showing {filtered.length === 0 ? 0 : start + 1}–{Math.min(start + pageSize, filtered.length)} of {filtered.length} channels
            </p>
          </div>
        </div>

        <div className="ibc-stats">
          <div className="gov-stat total"><b>{channels.length}</b><span>Total Channels</span></div>
          <div className="gov-stat passed"><b>{openCount}</b><span>Open</span></div>
          <div className="gov-stat voting"><b>{transferCount}</b><span>Transfer</span></div>
          <div className="gov-stat deposit"><b>{icaCount}</b><span>ICA Controllers</span></div>
        </div>

        <div className="gov-toolbar">
          <input
            type="search"
            className="gov-search"
            placeholder="Search channel ID, counterparty channel, or port (transfer / ICA)"
            value={query}
            onChange={event => setQuery(event.target.value)}
            aria-label="Search IBC channels"
          />
          <div className="gov-tabs">
            {['All', 'Open', 'Transfer', 'ICA'].map(value => (
              <button
                key={value}
                type="button"
                className={filter === value ? 'gov-tab active' : 'gov-tab'}
                onClick={() => setFilter(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <Table
          head={['Channel', 'Port', 'State', 'Counterparty', 'Notes']}
          rows={visible.map(channel => {
            const channelId = channel.channel_id || '';
            const channelLabel = channelId || '—';
            const port = channel.port_id || '';
            const portLabel = port || '—';
            const isLongPort = port.length > 24;
            const counterpartyChannel = channel.counterparty?.channel_id || '—';
            const note = C.ibcNotes?.[channelId] || '';

            return [
              <Link
                key="channel"
                to={to(`/ibc/${encodeURIComponent(port || 'transfer')}/${encodeURIComponent(channelId)}`)}
                className="ibc-ch"
                style={{ color: 'var(--ac)', fontWeight: 700, textDecoration: 'none' }}
              >
                {channelLabel}
              </Link>,
              <span className="ibc-port" title={port || undefined}>
                <code>{isLongPort ? short(port, 14) : portLabel}</code>
                {isLongPort && <Copy text={port} />}
              </span>,
              stateBadge(channel.state),
              <IbcCounterparty channelId={channelId} portId={port} cpChannel={counterpartyChannel} />,
              note ? <span className="badge">{note}</span> : <span className="muted">—</span>,
            ];
          })}
        />

        <div className="pager">
          <div className="pager-size">
            <span className="muted">Per page:</span>
            {[25, 50, 100].map(size => (
              <button
                key={size}
                type="button"
                className={pageSize === size ? 'gov-tab active' : 'gov-tab'}
                onClick={() => setPageSize(size)}
              >
                {size}
              </button>
            ))}
          </div>
          <div className="pager-nav">
            <button
              type="button"
              className="gov-refresh"
              disabled={safePage <= 1}
              onClick={() => setPage(current => Math.max(1, current - 1))}
            >
              ← Prev
            </button>
            <span className="pager-info">Page <b>{safePage}</b> of <b>{totalPages}</b></span>
            <button
              type="button"
              className="gov-refresh"
              disabled={safePage >= totalPages}
              onClick={() => setPage(current => Math.min(totalPages, current + 1))}
            >
              Next →
            </button>
          </div>
        </div>
      </>);
    }}</Load>
  );
}

function formatNsDuration(raw) {
  if (!raw) return '—';
  const match = /^(\d+)(?:\.\d+)?s$/i.exec(String(raw).trim());
  const sec = match ? Number(match[1]) : Number(raw) / 1e9;
  if (!Number.isFinite(sec) || sec <= 0) return String(raw);
  if (sec % 86400 === 0) return `${sec / 86400} Days`;
  if (sec >= 86400) return `${(sec / 86400).toFixed(2).replace(/\.?0+$/, '')} Days`;
  if (sec >= 60) return `${sec / 60} Mins`;
  return `${sec}s`;
}

export function IbcDetail() {
  const { chain, port: rawPort, channel } = useParams();
  const port = rawPort || 'transfer';
  const [txDir, setTxDir] = useState('IN');
  const [txState, setTxState] = useState({ loading: false, list: [], error: '' });

  useEffect(() => {
    setTxDir('IN');
  }, [chain, port, channel]);

  const s = useApi(async () => {
    need(channel, /^[a-z0-9-]{2,40}$/i);
    need(port, /^[a-z0-9._-]{2,80}$/i);

    const [chRes, csRes, connRes] = await Promise.all([
      api(`/ibc/core/channel/v1/channels/${encodeURIComponent(channel)}/ports/${encodeURIComponent(port)}`),
      api(`/ibc/core/channel/v1/channels/${encodeURIComponent(channel)}/ports/${encodeURIComponent(port)}/client_state`).catch(() => null),
      api(`/ibc/core/channel/v1/channels/${encodeURIComponent(channel)}/ports/${encodeURIComponent(port)}/connection`).catch(() => null),
    ]);

    const ch = chRes?.channel || {};
    const identifiedClient = csRes?.identified_client_state || {};
    const clientState = identifiedClient.client_state || {};
    const clientId = identifiedClient.client_id || connRes?.connection?.client_id || '—';
    const connectionId = ch.connection_hops?.[0] || connRes?.connection_id || '—';
    const cpConnectionId = connRes?.connection?.counterparty?.connection_id || '—';
    const cpClientId = connRes?.connection?.counterparty?.client_id || '—';

    return {
      ch,
      clientId,
      clientState,
      connectionId,
      cpConnectionId,
      cpClientId,
    };
  }, [chain, port, channel]);

  useEffect(() => {
    let active = true;
    if (!channel) return () => { active = false; };

    setTxState({ loading: true, list: [], error: '' });

    const eventConds = txDir === 'OUT'
      ? [
          `send_packet.packet_src_channel='${channel}'`,
          `fungible_token_packet.sender EXISTS AND send_packet.packet_src_channel='${channel}'`,
        ]
      : [
          `recv_packet.packet_dst_channel='${channel}'`,
          `write_acknowledgement.packet_dst_channel='${channel}'`,
        ];

    const fetchChannelTxs = async () => {
      for (const expr of eventConds) {
        const byQuery = await api(
          `/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(expr)}&order_by=ORDER_BY_DESC&pagination.limit=30`,
        ).catch(() => null);
        if (Array.isArray(byQuery?.tx_responses) && byQuery.tx_responses.length > 0) {
          return byQuery.tx_responses;
        }

        const byEvents = await api(
          `/cosmos/tx/v1beta1/txs?events=${encodeURIComponent(expr)}&order_by=ORDER_BY_DESC&pagination.limit=30`,
        ).catch(() => null);
        if (Array.isArray(byEvents?.tx_responses) && byEvents.tx_responses.length > 0) {
          return byEvents.tx_responses;
        }
      }
      return [];
    };

    fetchChannelTxs()
      .then(list => {
        if (!active) return;
        const dedup = new Map();
        for (const tx of list) {
          if (tx?.txhash && !dedup.has(tx.txhash)) dedup.set(tx.txhash, tx);
        }
        const sorted = [...dedup.values()].sort((a, b) => Number(b.height || 0) - Number(a.height || 0));
        setTxState({ loading: false, list: sorted, error: '' });
      })
      .catch(err => {
        if (!active) return;
        setTxState({ loading: false, list: [], error: err instanceof Error ? err.message : String(err) });
      });

    return () => { active = false; };
  }, [chain, channel, txDir]);

  const formatTxMessages = tx => {
    const msgs = tx?.tx?.body?.messages || [];
    const names = msgs.map(m => {
      const raw = String(m?.['@type'] || '').split('.').pop() || 'Tx';
      return raw.replace(/^Msg/, '');
    });
    return names.length ? names.join(', ') : (types(tx).join(', ') || (txDir === 'OUT' ? 'Transfer' : 'RecvPacket'));
  };

  const formatExactDate = iso => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  const channelTitle = channel.charAt(0).toUpperCase() + channel.slice(1);
  const dirTitle = txDir === 'OUT' ? 'Transfer Out' : 'Transfer In';

  return (
    <Load s={s}>{({ ch, clientId, clientState, connectionId, cpConnectionId, cpClientId }) => {
      const cpChainId = clientState.chain_id || 'Unknown';
      const cpPort = ch.counterparty?.port_id || port;
      const cpChannel = ch.counterparty?.channel_id || '—';
      const trustLevel = clientState.trust_level
        ? `${clientState.trust_level.numerator}/${clientState.trust_level.denominator}`
        : '—';
      const frozenHeight = clientState.frozen_height
        ? JSON.stringify({
            Revision_number: String(clientState.frozen_height.revision_number ?? '0'),
            Revision_height: String(clientState.frozen_height.revision_height ?? '0'),
          })
        : '—';
      const latestHeight = clientState.latest_height
        ? JSON.stringify({
            Revision_number: String(clientState.latest_height.revision_number ?? '0'),
            Revision_height: String(clientState.latest_height.revision_height ?? '0'),
          })
        : '—';
      const upgradePath = Array.isArray(clientState.upgrade_path) && clientState.upgrade_path.length
        ? clientState.upgrade_path.join(', ')
        : '—';

      return (<>
        <div className="crumbs" style={{ marginBottom: 12 }}>
          <Link to={to('/ibc')}>IBC Channels</Link> / <span>{channel}</span>
        </div>

        <div
          className="card"
          style={{
            padding: '24px 20px',
            marginBottom: 18,
            display: 'grid',
            gridTemplateColumns: '1fr auto 1fr',
            alignItems: 'center',
            textAlign: 'center',
            gap: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 24, fontWeight: 800 }}>{C.chainId}</div>
            <div className="mono muted" style={{ fontSize: 13, marginTop: 4 }}>
              {clientId} {connectionId}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 20, color: 'var(--ac)' }}>⇄</span>
            <span className={ch.state === 'STATE_OPEN' ? 'pill ok' : 'pill bad'}>
              {ch.state || 'UNKNOWN'}
            </span>
          </div>

          <div>
            <div style={{ fontSize: 24, fontWeight: 800 }}>{cpChainId}</div>
            <div className="mono muted" style={{ fontSize: 13, marginTop: 4 }}>
              {cpConnectionId} {cpClientId}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>IBC Client</h2>
          <code className="muted" style={{ fontSize: 13 }}>
            {clientState['@type'] || '/ibc.lightclients.tendermint.v1.ClientState'}
          </code>
        </div>

        <div className="params-grid" style={{ marginBottom: 20 }}>
          <div className="card">
            <div className="card-top"><small>Trust Parameters</small><span className="card-badge">ICS-07</span></div>
            <div className="param-row"><span>Trust Level</span><b>{trustLevel}</b></div>
            <div className="param-row"><span>Trusting Period</span><b>{formatNsDuration(clientState.trusting_period)}</b></div>
            <div className="param-row"><span>Unbonding Period</span><b>{formatNsDuration(clientState.unbonding_period)}</b></div>
            <div className="param-row"><span>Max Clock Drift</span><b>{formatNsDuration(clientState.max_clock_drift)}</b></div>
            <div className="param-row"><span>Frozen Height</span><code style={{ fontSize: 11.5 }}>{frozenHeight}</code></div>
            <div className="param-row"><span>Latest Height</span><code style={{ fontSize: 11.5 }}>{latestHeight}</code></div>
          </div>

          <div className="card">
            <div className="card-top"><small>Upgrade Parameters</small><span className="card-badge">Client State</span></div>
            <div className="param-row">
              <span>Allow Update After Expiry</span>
              <b>{clientState.allow_update_after_expiry === undefined ? '—' : (clientState.allow_update_after_expiry ? 'True' : 'False')}</b>
            </div>
            <div className="param-row">
              <span>Allow Update After Misbehaviour</span>
              <b>{clientState.allow_update_after_misbehaviour === undefined ? '—' : (clientState.allow_update_after_misbehaviour ? 'True' : 'False')}</b>
            </div>
            <div className="param-row">
              <span>Upgrade Path</span>
              <code style={{ fontSize: 12 }}>{upgradePath}</code>
            </div>
          </div>
        </div>

        <h2 style={{ marginBottom: 10 }}>Channels</h2>
        <Table
          head={['Txs', 'Channel Id', 'Port Id', 'State', 'Counterparty', 'Hops', 'Version', 'Ordering']}
          rows={[[
            <div key="txs" style={{ display: 'inline-flex', gap: 6 }}>
              <button
                type="button"
                className={txDir === 'OUT' ? 'stake-btn' : 'stake-btn ghost'}
                style={{ padding: '4px 10px', fontSize: 11, fontWeight: 700 }}
                onClick={() => setTxDir('OUT')}
              >
                OUT
              </button>
              <button
                type="button"
                className={txDir === 'IN' ? 'stake-btn' : 'stake-btn ghost'}
                style={{ padding: '4px 10px', fontSize: 11, fontWeight: 700 }}
                onClick={() => setTxDir('IN')}
              >
                IN
              </button>
            </div>,
            <b key="cid" className="mono">{channel}</b>,
            <code key="pid">{port}</code>,
            <span key="st" className={ch.state === 'STATE_OPEN' ? 'pill ok' : 'pill bad'}>{ch.state || '—'}</span>,
            <code key="cp">{cpPort}/{cpChannel}</code>,
            <code key="hp">{connectionId}</code>,
            <code key="vr">{ch.version || 'ics20-1'}</code>,
            <span key="or" className="mono">{ch.ordering || 'ORDER_UNORDERED'}</span>,
          ]]}
        />

        <div style={{ marginTop: 22 }}>
          <h2 style={{ marginBottom: 10 }}>
            Transactions ({channelTitle} {dirTitle})
          </h2>

          {txState.loading ? (
            <p className="muted" role="status">Querying on-chain IBC {txDir} packets for {channel}…</p>
          ) : txState.error ? (
            <p className="err">Query failed: {txState.error}</p>
          ) : (
            <Table
              head={['Height', 'Tx Hash', 'Messages', 'Time']}
              rows={txState.list.map(tx => [
                <Link key="ht" to={to('/block/' + tx.height)} className="mono">{tx.height}</Link>,
                <span key="h" className="mono" style={{ wordBreak: 'break-all' }}>
                  <Link to={to('/tx/' + tx.txhash)} style={{ color: 'var(--ac)' }}>{tx.txhash}</Link>{' '}
                  <Copy text={tx.txhash} />
                </span>,
                <span key="msg" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>{formatTxMessages(tx)}</span>
                  {tx.code === 0
                    ? <span style={{ color: '#22c55e', fontWeight: 800 }}>✓</span>
                    : <span style={{ color: '#ef4444', fontWeight: 800 }}>✕</span>}
                </span>,
                <span key="tm" className="mono muted">{formatExactDate(tx.timestamp)}</span>,
              ])}
              empty={`No ${dirTitle} transactions found on-chain for ${channel}.`}
            />
          )}
        </div>
      </>);
    }}</Load>
  );
}

export function Staking() {
  const { chain } = useParams();
  const { acct, connect: connectWallet, busy: walletBusy } = useKeplr();
  const wallet = acct?.id === C.id ? acct.address : '';
  const [modal, setModal] = useState(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tick, setTick] = useState(0);
  const [validatorPage, setValidatorPage] = useState(1);

  useEffect(() => {
    setValidatorPage(1);
  }, [chain, tick]);

  const s = useApi(async () => {
    const valsRes = await api(BONDED);
    const validators = (valsRes.validators || []).sort((a, b) => {
      const aTokens = BigInt(a.tokens);
      const bTokens = BigInt(b.tokens);
      return bTokens > aTokens ? 1 : bTokens < aTokens ? -1 : 0;
    });

    if (!wallet) return { validators, balance: 0n, delegations: [], rewards: 0n };

    const [balRes, delRes, rewRes] = await Promise.all([
      api(`/cosmos/bank/v1beta1/balances/${wallet}`),
      api(`/cosmos/staking/v1beta1/delegations/${wallet}`),
      api(`/cosmos/distribution/v1beta1/delegators/${wallet}/rewards`),
    ]);
    const balance = (balRes.balances || []).find(coin => coin.denom === C.denom);
    const reward = (rewRes.total || []).find(coin => coin.denom === C.denom);

    return {
      validators,
      balance: BigInt(balance?.amount || '0'),
      delegations: delRes.delegation_responses || [],
      rewards: reward ? decimalRewardToBaseUnits(reward.amount) : 0n,
    };
  }, [chain, wallet, tick]);

  const handleSubmit = async event => {
    event.preventDefault();
    if (!modal || !wallet) return;
    setBusy(true);
    setNotice(null);
    try {
      const { sendStakeTx, toBaseUnits } = await import('./stakingTx.js');
      const amountUnits = BigInt(toBaseUnits(amount));
      if (amountUnits > modal.maxAmount) {
        throw new Error('Amount exceeds the available balance or delegation.');
      }
      const txHash = await sendStakeTx({
        type: modal.mode,
        validatorAddress: modal.val.operator_address,
        amount,
        expectedDelegator: wallet,
      });
      setNotice({ ok: true, text: `Success! Tx: ${short(txHash, 10)}` });
      setModal(null);
      setAmount('');
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleClaimAll = async delegations => {
    const allValidators = delegations.map(item => item.delegation.validator_address).filter(Boolean);
    if (!allValidators.length || !wallet) return;
    setBusy(true);
    setNotice(null);
    try {
      const { sendStakeTx } = await import('./stakingTx.js');
      const txHash = await sendStakeTx({
        type: 'claim',
        allValidators,
        expectedDelegator: wallet,
      });
      setNotice({ ok: true, text: `Rewards claimed! Tx: ${short(txHash, 10)}` });
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Load s={s}>{({ validators, balance, delegations, rewards }) => {
      const stakedMap = new Map(
        delegations.map(item => [item.delegation.validator_address, BigInt(item.balance.amount)])
      );
      const totalStaked = delegations.reduce((total, item) => total + BigInt(item.balance.amount), 0n);
      const totalValidatorPages = Math.max(1, Math.ceil(validators.length / VALIDATORS_PER_PAGE));
      const safeValidatorPage = Math.min(validatorPage, totalValidatorPages);
      const validatorStart = (safeValidatorPage - 1) * VALIDATORS_PER_PAGE;
      const pagedValidators = validators.slice(validatorStart, validatorStart + VALIDATORS_PER_PAGE);

      return (<>
        <div className="stake-head">
          <div>
            <h2 style={{ margin: 0 }}>Staking — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Delegate {C.display} directly from your connected wallet and earn staking rewards
            </p>
          </div>
          {wallet && (
            <button
              className="kbtn"
              disabled={busy || rewards === 0n || !delegations.length}
              onClick={() => handleClaimAll(delegations)}
            >
              {busy ? 'Signing…' : `Claim Rewards (${fmtCompact(rewards)} ${C.display})`}
            </button>
          )}
        </div>

        {notice && (
          <p className={notice.ok ? 'pill ok' : 'pill bad'} style={{ display: 'inline-block', marginBottom: 14 }}>
            {notice.text}
          </p>
        )}

        <div className="cards">
          <Card k="Available Balance" v={`${fmtCompact(balance)} ${C.display}`} hint={wallet ? short(wallet, 10) : 'Connect wallet'} />
          <Card k="Your Staked" v={`${fmtCompact(totalStaked)} ${C.display}`} hint={`${delegations.length} active delegation(s)`} />
          <Card k="Pending Rewards" v={`${fmtCompact(rewards)} ${C.display}`} hint="Available to claim" />
        </div>

        <h2>Choose a Validator ({validators.length})</h2>
        <Table
          head={['#', 'Validator', 'Voting Power', 'Commission', 'Your Stake', 'Action']}
          rows={pagedValidators.map((validator, index) => {
            const myStake = stakedMap.get(validator.operator_address) || 0n;
            const moniker = validator.description?.moniker || 'Validator';
            return [
              validatorStart + index + 1,
              <div className="val-cell">
                <ValidatorAvatar
                  moniker={moniker}
                  identity={validator.description?.identity}
                  customSrc={getValidatorLogo(validator)}
                  size={32}
                />
                <span className="val-name">{moniker}</span>
              </div>,
              `${fmtCompact(validator.tokens)} ${C.display}`,
              `${(Number(validator.commission.commission_rates.rate) * 100).toFixed(1)}%`,
              myStake > 0n ? <b>{fmtCompact(myStake)} {C.display}</b> : <span className="muted">0</span>,
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  className="stake-btn"
                  disabled={busy || walletBusy}
                  onClick={() => wallet
                    ? setModal({ mode: 'delegate', val: validator, maxAmount: balance })
                    : connectWallet(C)}
                >
                  {wallet ? 'Delegate' : 'Connect'}
                </button>
                {myStake > 0n && wallet && (
                  <button
                    className="stake-btn ghost"
                    disabled={busy || walletBusy}
                    onClick={() => setModal({ mode: 'undelegate', val: validator, maxAmount: myStake })}
                  >
                    Undelegate
                  </button>
                )}
              </div>,
            ];
          })}
        />
        {validators.length > VALIDATORS_PER_PAGE && (
          <div className="val-uptime-pager" aria-label="Validator list pagination">
            <button
              type="button"
              className="val-page-btn"
              onClick={() => setValidatorPage(page => Math.max(1, page - 1))}
              disabled={safeValidatorPage <= 1}
            >
              ← Prev
            </button>
            <span className="val-page-info">
              Page <strong>{safeValidatorPage}</strong> of <strong>{totalValidatorPages}</strong>
              {' '}({VALIDATORS_PER_PAGE} validators per page)
            </span>
            <button
              type="button"
              className="val-page-btn"
              onClick={() => setValidatorPage(page => Math.min(totalValidatorPages, page + 1))}
              disabled={safeValidatorPage >= totalValidatorPages}
            >
              Next →
            </button>
          </div>
        )}

        {modal && (
          <div className="modal" onClick={() => !busy && setModal(null)}>
            <div className="sheet" style={{ maxWidth: 440 }} onClick={event => event.stopPropagation()}>
              <button className="x" onClick={() => !busy && setModal(null)}>✕</button>
              <h2 style={{ marginTop: 0, textTransform: 'capitalize' }}>
                {modal.mode} — {modal.val.description?.moniker || 'Validator'}
              </h2>
              <p className="muted">
                {modal.mode === 'delegate' ? 'Available' : 'Delegated'}: <b>{fmt(modal.maxAmount)} {C.display}</b>
              </p>
              <form onSubmit={handleSubmit} style={{ marginTop: 12 }}>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={`Amount in ${C.display}`}
                  value={amount}
                  onChange={event => setAmount(event.target.value)}
                  required
                />
                <button type="button" className="stake-btn ghost" onClick={() => setAmount(fmt(modal.maxAmount).replace(/,/g, ''))}>
                  Max
                </button>
                <button type="submit" disabled={busy}>
                  {busy ? 'Signing…' : modal.mode === 'delegate' ? 'Confirm Delegate' : 'Confirm Undelegate'}
                </button>
              </form>
            </div>
          </div>
        )}
      </>);
    }}</Load>
  );
}

export function Governance() {
  const { chain } = useParams();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [votingId, setVotingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [tick, setTick] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [propTitle, setPropTitle] = useState('');
  const [propSummary, setPropSummary] = useState('');
  const [propDeposit, setPropDeposit] = useState('10');
  const [submittingProp, setSubmittingProp] = useState(false);

  const s = useApi(async () => {
    let govVersion = 'v1';
    let proposals;
    try {
      proposals = await fetchAllGovernanceProposals('v1');
    } catch (error) {
      if (!(error instanceof Error) || !/^404(?:\s|$)/.test(error.message)) throw error;
      govVersion = 'v1beta1';
      proposals = await fetchAllGovernanceProposals('v1beta1');
    }
    const activeProposals = proposals.filter(proposal =>
      String(proposal.status || '').includes('VOTING')
    );
    const liveTallies = await Promise.all(activeProposals.map(async proposal => {
      const id = String(proposal.id ?? proposal.proposal_id ?? '0');
      try {
        const tallyResponse = await api(`/cosmos/gov/${govVersion}/proposals/${id}/tally`);
        const tally = tallyResponse.tally || tallyResponse.tally_result;
        if (!tally) throw new Error('Governance tally response did not include tally data');
        return { id, tally, error: null };
      } catch (error) {
        return { id, tally: null, error: error instanceof Error ? error.message : String(error) };
      }
    }));
    const tallyById = new Map(liveTallies.map(result => [result.id, result]));
    const normalizedProposals = proposals
      .map(proposal => {
        const id = String(proposal.id ?? proposal.proposal_id ?? '0');
        const liveTally = tallyById.get(id);
        return normalizeProposal(proposal, govVersion, liveTally?.tally, liveTally?.error);
      })
      .sort((a, b) => {
        const left = BigInt(a.id);
        const right = BigInt(b.id);
        return left > right ? -1 : left < right ? 1 : 0;
      });

    let bondedTokens = null;
    let poolError = null;
    try {
      const pool = await api('/cosmos/staking/v1beta1/pool');
      if (pool?.pool?.bonded_tokens == null) {
        throw new Error('Staking pool response did not include bonded_tokens');
      }
      bondedTokens = BigInt(pool.pool.bonded_tokens);
    } catch (error) {
      poolError = error instanceof Error ? error.message : String(error);
    }

    return { proposals: normalizedProposals, govVersion, bondedTokens, poolError };
  }, [chain, tick], 30000);

  const handleVote = async (proposal, option) => {
    setVotingId(proposal.id);
    setNotice(null);
    try {
      const { sendVoteTx } = await import('./govTx.js');
      const txHash = await sendVoteTx({
        proposalId: proposal.id,
        option,
        govVersion: proposal.govVersion,
      });
      setNotice({ ok: true, text: `Vote submitted. Tx: ${short(txHash, 10)}` });
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setVotingId(null);
    }
  };

  const handleSubmitProposal = async (event, govVersion) => {
    event.preventDefault();
    setSubmittingProp(true);
    setNotice(null);
    try {
      const { sendSubmitProposalTx } = await import('./govTx.js');
      const txHash = await sendSubmitProposalTx({
        title: propTitle,
        summary: propSummary,
        initialDeposit: propDeposit,
        govVersion,
      });
      setNotice({ ok: true, text: `Proposal submitted. Tx: ${short(txHash, 10)}` });
      setPropTitle('');
      setPropSummary('');
      setShowCreate(false);
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSubmittingProp(false);
    }
  };

  return (
    <Load s={s}>{({ proposals, govVersion, bondedTokens, poolError }) => {
      const counts = proposals.reduce((result, proposal) => {
        result[proposal.status] = (result[proposal.status] || 0) + 1;
        return result;
      }, {});
      const totalVotes = proposals.reduce((sum, proposal) => sum + proposal.totalVotes, 0n);
      const filtered = proposals.filter(proposal => {
        const matchesFilter = filter === 'All' || proposal.status === filter;
        const text = `${proposal.id} ${proposal.title} ${proposal.summary}`.toLowerCase();
        return matchesFilter && text.includes(query.trim().toLowerCase());
      });
      const bondedDisplay = bondedTokens === null
        ? 'Unavailable'
        : `${fmtCompact(bondedTokens)} ${C.display}`;

      return (<>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>Governance — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Browse proposals, submit new proposals, and vote with Spider Vault or Keplr. Open a proposal for parameters, tally, timeline, and votes.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="stake-btn" onClick={() => setShowCreate(v => !v)}>
              {showCreate ? 'Close form' : '+ New Proposal'}
            </button>
            <button className="stake-btn ghost" onClick={() => setTick(value => value + 1)}>Refresh</button>
          </div>
        </div>

        {showCreate && (
          <form className="card" style={{ marginBottom: 16, padding: 16 }} onSubmit={e => handleSubmitProposal(e, govVersion)}>
            <h3 style={{ margin: '0 0 10px' }}>Submit Governance Proposal</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              <input
                className="gov-search"
                style={{ width: '100%' }}
                value={propTitle}
                onChange={e => setPropTitle(e.target.value)}
                placeholder="Proposal title (e.g. Community Parameter Update)"
                required
              />
              <textarea
                className="gov-search"
                style={{ width: '100%', minHeight: 88, resize: 'vertical', paddingTop: 10 }}
                value={propSummary}
                onChange={e => setPropSummary(e.target.value)}
                placeholder="Proposal summary & details (at least 10 characters)"
                required
              />
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="muted" style={{ fontSize: 13 }}>
                  Initial Deposit ({C.display}):
                  <input
                    className="gov-search"
                    style={{ width: 130, marginLeft: 8 }}
                    value={propDeposit}
                    onChange={e => setPropDeposit(e.target.value)}
                    placeholder="10"
                  />
                </label>
                <button className="stake-btn" type="submit" disabled={submittingProp}>
                  {submittingProp ? 'Submitting…' : 'Submit Proposal'}
                </button>
                <button className="stake-btn ghost" type="button" onClick={() => setShowCreate(false)}>
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}

        {notice && (
          <p className={notice.ok ? 'pill ok' : 'pill bad'} style={{ display: 'inline-block', marginBottom: 14 }}>
            {notice.text}
          </p>
        )}
        {poolError && (
          <p className="gov-warning">
            Bonded stake could not be loaded: {poolError}. Proposal data is still available.
          </p>
        )}

        <div className="cards gov-stats">
          <Card k="Proposals" v={proposals.length} hint="Latest loaded proposals" />
          <Card k="Voting" v={counts.Voting || 0} hint="Currently accepting votes" />
          <Card k="Total votes" v={fmtCompact(totalVotes)} hint="Tally across loaded proposals" />
          <Card k="Bonded stake" v={bondedDisplay} hint="Current bonded token pool" />
        </div>

        <div className="gov-controls">
          <input
            className="gov-search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search proposal ID, title or description"
            aria-label="Search governance proposals"
          />
          <div className="tabs gov-tabs">
            {['All', 'Voting', 'Deposit', 'Passed', 'Rejected'].map(status => (
              <button
                key={status}
                className={filter === status ? 'on' : ''}
                onClick={() => setFilter(status)}
              >
                {status} {status === 'All' ? `(${proposals.length})` : `(${counts[status] || 0})`}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="muted">No proposals match this search and filter.</p>
        ) : (
          <div className="gov-list">
            {filtered.map(proposal => {
              const turnout = bondedTokens !== null && bondedTokens > 0n
                ? Number((proposal.totalVotes * 10000n) / bondedTokens) / 100
                : null;
              return (
                <article className="gov-proposal" key={proposal.id}>
                  <Link to={to(`/governance/${proposal.id}`)} className="gov-proposal-link">
                  <div className="gov-proposal-top">
                    <div className="gov-title-wrap">
                      <span className="gov-id">#{proposal.id}</span>
                      <h3>{proposal.title}</h3>
                    </div>
                    <div className="gov-badges">
                      <span className={`gov-status gov-status-${proposal.status.toLowerCase()}`}>{proposal.status}</span>
                      <span className="gov-type">{proposal.typeLabel}</span>
                    </div>
                  </div>
                  <p className="gov-description">{proposal.summary}</p>

                  <div className="gov-tally-head">
                    <span>On-chain tally</span>
                    <span>
                      {fmtCompact(proposal.totalVotes)} votes
                      {turnout === null ? '' : ` · ${turnout.toFixed(2)}% of bonded stake`}
                    </span>
                  </div>
                  <div
                    className="gov-tally"
                    role="img"
                    aria-label={`Yes ${proposal.yesPct}%, no ${proposal.noPct}%, veto ${proposal.vetoPct}%, abstain ${proposal.abstainPct}%`}
                  >
                    <i className="gov-yes" style={{ width: `${proposal.yesPct}%` }} />
                    <i className="gov-no" style={{ width: `${proposal.noPct}%` }} />
                    <i className="gov-veto" style={{ width: `${proposal.vetoPct}%` }} />
                    <i className="gov-abstain" style={{ width: `${proposal.abstainPct}%` }} />
                  </div>
                  <div className="gov-tally-labels">
                    <span><i className="gov-yes-dot" />Yes {proposal.yesPct.toFixed(2)}%</span>
                    <span><i className="gov-no-dot" />No {proposal.noPct.toFixed(2)}%</span>
                    <span><i className="gov-veto-dot" />Veto {proposal.vetoPct.toFixed(2)}%</span>
                    <span><i className="gov-abstain-dot" />Abstain {proposal.abstainPct.toFixed(2)}%</span>
                  </div>
                  {proposal.tallyError && (
                    <p className="gov-tally-error">
                      Live tally unavailable: {proposal.tallyError}. Showing the proposal's final tally if available.
                    </p>
                  )}
                  </Link>

                  {proposal.status === 'Voting' && (
                    <div className="gov-vote-actions">
                      {[
                        { option: 1, label: 'Yes' },
                        { option: 2, label: 'Abstain' },
                        { option: 3, label: 'No' },
                        { option: 4, label: 'No with veto' },
                      ].map(vote => (
                        <button
                          key={vote.option}
                          className="stake-btn ghost"
                          disabled={votingId !== null}
                          onClick={() => handleVote(proposal, vote.option)}
                        >
                          {votingId === proposal.id ? 'Signing…' : vote.label}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <p className="gov-api-note">Governance API: {govVersion}</p>
      </>);
    }}</Load>
  );
}

export function ChainInfo() {
  const { chain } = useParams();
  const nodeInfo = useApi(() => api('/cosmos/base/tendermint/v1beta1/node_info'), [chain]);
  const info = nodeInfo.data?.default_node_info || {};
  const appInfo = nodeInfo.data?.application_version || {};

  const rows = [
    ['Network Name', C.name],
    ['Type', <span className="badge">{C.type || 'mainnet'}</span>],
    ['Chain ID', <><code>{C.chainId}</code> <Copy text={C.chainId} /></>],
    ['Base Denom', <><code>{C.denom}</code> <Copy text={C.denom} /></>],
    ['Display Asset', <b>{C.display}</b>],
    ['Decimals', String(C.decimals ?? 6)],
    ['Address Prefix', C.prefix ? <code>{C.prefix}1...</code> : '—'],
    ['LCD (REST)', <><code>{C.lcd}</code> <Copy text={C.lcd} /></>],
    ['RPC', <><code>{C.rpc}</code> <Copy text={C.rpc} /></>],
    ['Chain Version', appInfo.version ? <code>{appInfo.app_name ? `${appInfo.app_name} ` : ''}{appInfo.version}</code> : (C.chainId === 'luxa-1' ? <code>luxad v2.0.0</code> : '—')],
    ['Node Version (CometBFT)', info.version ? <code>{info.version}</code> : '—'],
    ['App / SDK', appInfo.name ? <code>{appInfo.name} ({appInfo.cosmos_sdk_version || '—'})</code> : '—'],
  ];

  return (
    <>
      <div className="info-head">
        <LogoOrText logo={C.logo} label={C.name} size={42} />
        <div>
          <h2 style={{ margin: 0 }}>{C.name} — Chain Info</h2>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            Network parameters, public endpoints, and live node metadata
          </p>
        </div>
      </div>
      {nodeInfo.error && <p className="err">Could not load live node metadata: {nodeInfo.error}</p>}
      <Table head={['Parameter', 'Value']} rows={rows} />
    </>
  );
}

export function Contributors() {
  const [contributors, setContributors] = useState([]);
  const [contributorsError, setContributorsError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/contributors.json', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`Contributor list request failed (HTTP ${response.status})`);
        return response.json();
      })
      .then(data => {
        if (!Array.isArray(data) || data.some(contributor => !isContributor(contributor))) {
          throw new Error('Contributor list has an invalid format');
        }
        setContributors(data);
        setContributorsError('');
      })
      .catch(error => {
        if (error?.name === 'AbortError') return;
        setContributors([]);
        setContributorsError(error instanceof Error ? error.message : String(error));
      });

    return () => controller.abort();
  }, []);

  return (
    <section className="anode-contrib-page">
      <div className="anode-hero-card">
        <img
          src="/images/LUXA_ECOSYSTEM_Banner.png"
          alt="LUXA Ecosystem"
          className="anode-banner-img"
        />
        <h1 className="anode-hero-title">
          The <span>LUXA</span> Validator &amp; Builder Network
        </h1>
        <p className="anode-dedication">
          Built with passion for the <strong>Cosmonaut community</strong> and dedicated to every validator &amp; builder who doesn’t have their own block explorer yet — providing an open, zero-backend home for our entire interchain ecosystem. <span className="anode-heart">❤️</span>
        </p>

        <div className="anode-pillars">
          <div className="anode-pillar"><span className="anode-pillar-dot" /><span>Zero-Backend Explorer</span></div>
          <div className="anode-pillar"><span className="anode-pillar-dot" /><span>Multi-Chain RPC &amp; IBC</span></div>
          <div className="anode-pillar"><span className="anode-pillar-dot" /><span>Open Source for Validators</span></div>
          <div className="anode-pillar"><span className="anode-pillar-dot" /><span>Community First</span></div>
        </div>
      </div>

      <img className="anode-scan-logo" src="/images/scan-explorer.png" alt="Scan Explorer" />

      <div className="gov-head" style={{ marginBottom: 18 }}>
        <div>
          <h2 className="anode-section-title">Ecosystem Contributors</h2>
          <p className="anode-section-sub">
            All contributors follow the unified card standard (only your Scan collaboration, no raw links or custom highlights — everyone is equal).
          </p>
        </div>
        <a
          href="https://github.com/luxaecosystem/luxa-explorer/edit/main/public/contributors.json"
          target="_blank"
          rel="noreferrer"
          className="gov-refresh"
        >
          + Add Your Name (PR)
        </a>
      </div>

      {contributorsError && <p className="err">Could not load contributors: {contributorsError}</p>}
      {contributors.length > 0 ? (
        <div className="anode-contrib-grid">
          {contributors.map((item, index) => {
            const github = safeHttpsUrl(item.github);
            const ghMatch = github ? /github\.com\/([^/?#]+)/i.exec(github) : null;
            const avatarSrc = ghMatch ? `https://github.com/${ghMatch[1]}.png?size=96` : '/images/Git.png';
            const cleanContrib = String(item.contribution || '')
              .replace(/https?:\/\/[^\s;]+/gi, '')
              .replace(/\s*[;:]\s*(?=[;:]|$)/g, '')
              .replace(/\s{2,}/g, ' ')
              .trim();
            return (
              <div key={`${item.name}-${index}`} className="anode-contrib-card">
                <div className="anode-contrib-top">
                  <img
                    src={avatarSrc}
                    alt={item.name}
                    width={48}
                    height={48}
                    className="anode-clean-logo"
                    onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/Git.png'; }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="anode-contrib-name">{item.name}</div>
                    <div className="anode-contrib-role">{item.role}</div>
                  </div>
                </div>

                <p className="anode-contrib-desc">{cleanContrib || 'Scan Explorer Contributor'}</p>

                <div className="anode-contrib-links">
                  {github ? (
                    <a href={github} target="_blank" rel="noreferrer">GitHub Profile ↗</a>
                  ) : (
                    <span className="muted" style={{ fontSize: 12 }}>Verified Contributor</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : !contributorsError ? (
        <p className="muted">No contributors listed yet.</p>
      ) : null}
    </section>
  );
}

/* ============================================================
   DEDICATED SCANNER PAGES: BLOCKS · TRANSACTIONS · ASSETS · PARAMETERS · CONTRACTS
   ============================================================ */

export function BlocksList() {
  const { chain } = useParams();
  const [cursor, setCursor] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { setCursor(null); }, [chain]);

  const s = useApi(async () => {
    const latestRes = await api('/cosmos/base/tendermint/v1beta1/blocks/latest');
    const latestH = Number(latestRes.block?.header?.height || 0);
    const startH = cursor ? Math.min(latestH, cursor) : latestH;
    const count = 20;
    const heights = [];
    for (let h = startH; h >= 1 && heights.length < count; h--) heights.push(h);

    const blocks = await Promise.all(
      heights.map(h =>
        api(`/cosmos/base/tendermint/v1beta1/blocks/${h}`).catch(() => null),
      ),
    );
    const valid = blocks.filter(Boolean).map(b => ({
      height: Number(b.block?.header?.height || 0),
      hash: b.block_id?.hash || '',
      time: b.block?.header?.time || '',
      proposer: b.block?.header?.proposer_address || '',
      txs: Array.isArray(b.block?.data?.txs) ? b.block.data.txs.length : 0,
    }));
    let avgTime = null;
    if (valid.length >= 2) {
      const t0 = new Date(valid[0].time).getTime();
      const t1 = new Date(valid[valid.length - 1].time).getTime();
      if (t0 > t1) avgTime = ((t0 - t1) / 1000 / (valid.length - 1)).toFixed(2) + 's';
    }
    return { latestH, startH, valid, avgTime };
  }, [chain, cursor, tick]);

  return (
    <Load s={s}>{({ latestH, startH, valid, avgTime }) => {
      const endH = valid.length ? valid[valid.length - 1].height : startH;
      const totalTxs = valid.reduce((sum, b) => sum + b.txs, 0);
      return (<>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>Blocks — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>Live block production stream and block metadata.</p>
          </div>
          <button className="stake-btn ghost" onClick={() => { setCursor(null); setTick(t => t + 1); }}>Refresh latest</button>
        </div>

        <div className="cards gov-stats">
          <Card k="Latest height" v={`#${latestH.toLocaleString()}`} hint={C.chainId} />
          <Card k="Avg block time" v={avgTime || '—'} hint={`Across ${valid.length} blocks`} />
          <Card k="Txs in window" v={totalTxs} hint={`Blocks #${endH} – #${startH}`} />
        </div>

        <Table
          head={['Height', 'Block Hash', 'Txs', 'Time']}
          rows={valid.map(b => [
            <Link key="h" to={to('/block/' + b.height)}><b>#{b.height}</b></Link>,
            <span key="id" className="mono">{short(b.hash, 12)}</span>,
            <span key="tx" className={b.txs > 0 ? 'pill ok' : 'muted'}>{b.txs}</span>,
            <span key="tm" className="muted">{b.time ? ago(b.time) : '—'}</span>,
          ])}
        />

        <div className="val-uptime-pager">
          <button
            className="val-page-btn"
            disabled={!cursor || startH >= latestH}
            onClick={() => setCursor(Math.min(latestH, startH + 20))}
          >
            ← Newer
          </button>
          <span className="muted" style={{ fontSize: 13 }}>Blocks #{endH} – #{startH}</span>
          <button
            className="val-page-btn"
            disabled={endH <= 1}
            onClick={() => setCursor(Math.max(1, endH - 1))}
          >
            Older →
          </button>
        </div>
      </>);
    }}</Load>
  );
}

export function TransactionsList() {
  const { chain } = useParams();
  const [cursor, setCursor] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { setCursor(null); }, [chain]);

  const s = useApi(async () => {
    const latestRes = await api('/cosmos/base/tendermint/v1beta1/blocks/latest');
    const latestH = Number(latestRes.block?.header?.height || 0);
    const startH = cursor ? Math.min(latestH, cursor) : latestH;
    const windowSize = 15;
    const minH = Math.max(1, startH - windowSize + 1);

    const queries = [];
    for (let h = startH; h >= minH; h--) {
      queries.push(
        api(`/cosmos/tx/v1beta1/txs?events=tx.height%3D${h}&pagination.limit=50`)
          .catch(() => ({ tx_responses: [] })),
      );
    }
    const pages = await Promise.all(queries);
    const txs = [];
    for (const p of pages) {
      for (const r of (p?.tx_responses || [])) {
        txs.push({
          hash: r.txhash,
          height: Number(r.height || 0),
          code: Number(r.code || 0),
          timestamp: r.timestamp || '',
          types: types(r.tx),
          gasUsed: r.gas_used || '0',
        });
      }
    }
    txs.sort((a, b) => b.height - a.height);
    return { latestH, startH, minH, txs };
  }, [chain, cursor, tick]);

  return (
    <Load s={s}>{({ latestH, startH, minH, txs }) => (
      <>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>Transactions — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Newest first · Browse transactions from blocks retained by the node.
            </p>
          </div>
          <button className="stake-btn ghost" onClick={() => { setCursor(null); setTick(t => t + 1); }}>Refresh latest</button>
        </div>

        <div className="cards gov-stats">
          <Card k="Latest block" v={`#${latestH.toLocaleString()}`} hint={C.chainId} />
          <Card k="Window scanned" v={`#${minH} – #${startH}`} hint="15-block range" />
          <Card k="Transactions" v={txs.length} hint="Found in this range" />
        </div>

        {txs.length ? (
          <Table
            head={['Tx Hash', 'Type', 'Block', 'Status', 'Time']}
            rows={txs.map(t => [
              <Link key="tx" className="mono" to={to('/tx/' + t.hash)}>{short(t.hash, 10)}</Link>,
              <span key="tp">{t.types || 'Tx'}</span>,
              <Link key="bl" to={to('/block/' + t.height)}>#{t.height}</Link>,
              <Pill key="st" ok={t.code === 0} label={t.code === 0 ? 'Success' : `Err ${t.code}`} />,
              <span key="tm" className="muted">{t.timestamp ? ago(t.timestamp) : '—'}</span>,
            ])}
          />
        ) : (
          <div className="card" style={{ padding: 24, textAlign: 'center' }}>
            <p className="muted" style={{ margin: 0 }}>
              No transactions in blocks #{minH} – #{startH}. Continue to older blocks.
            </p>
          </div>
        )}

        <div className="val-uptime-pager">
          <button
            className="val-page-btn"
            disabled={!cursor || startH >= latestH}
            onClick={() => setCursor(Math.min(latestH, startH + 15))}
          >
            ← Newer
          </button>
          <span className="muted" style={{ fontSize: 13 }}>From block #{startH}</span>
          <button
            className="val-page-btn"
            disabled={minH <= 1}
            onClick={() => setCursor(Math.max(1, minH - 1))}
          >
            Older →
          </button>
        </div>
      </>
    )}</Load>
  );
}

export function Assets() {
  const { chain } = useParams();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [chain]);

  const s = useApi(async () => {
    const [supRes, metaRes, traceRes] = await Promise.all([
      api('/cosmos/bank/v1beta1/supply?pagination.limit=200').catch(() => ({ supply: [] })),
      api('/cosmos/bank/v1beta1/denoms_metadata?pagination.limit=200').catch(() => ({ metadatas: [] })),
      api('/ibc/apps/transfer/v1/denom_traces?pagination.limit=200').catch(() => ({ denom_traces: [] })),
    ]);
    const metaMap = new Map();
    for (const m of (metaRes?.metadatas || [])) metaMap.set(m.base, m);

    const traceMap = new Map();
    for (const tr of (traceRes?.denom_traces || [])) {
      traceMap.set(tr.base_denom, tr);
    }

    const items = (supRes?.supply || []).map(coin => {
      const denom = String(coin.denom || '');
      const isIbc = denom.startsWith('ibc/');
      const isNativePrimary = denom === C.denom;
      const meta = metaMap.get(denom);
      let symbol = isNativePrimary ? C.display : (meta?.symbol || meta?.display || denom);
      let decimals = isNativePrimary ? (C.decimals ?? 6) : 6;
      if (meta?.denom_units) {
        const disp = meta.denom_units.find(u => u.denom === (meta.display || meta.symbol));
        if (disp && Number.isFinite(disp.exponent)) decimals = disp.exponent;
      }
      if (!meta && denom.startsWith('u') && denom.length <= 8) {
        symbol = denom.slice(1).toUpperCase();
      }
      return {
        denom,
        symbol,
        name: meta?.name || (isNativePrimary ? C.name : symbol),
        decimals,
        amount: coin.amount || '0',
        kind: isIbc ? 'IBC' : (denom.startsWith('factory/') ? 'Factory' : 'Native'),
      };
    });

    items.sort((a, b) => {
      if (a.denom === C.denom) return -1;
      if (b.denom === C.denom) return 1;
      if (a.kind !== b.kind) return a.kind === 'Native' ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });

    return { items };
  }, [chain]);

  return (
    <Load s={s}>{({ items }) => {
      const nativeCnt = items.filter(i => i.kind === 'Native').length;
      const ibcCnt = items.filter(i => i.kind === 'IBC').length;
      const filtered = items.filter(i =>
        !q.trim() ||
        i.symbol.toLowerCase().includes(q.trim().toLowerCase()) ||
        i.denom.toLowerCase().includes(q.trim().toLowerCase()) ||
        i.name.toLowerCase().includes(q.trim().toLowerCase()),
      );
      const pageSize = 20;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      const safePage = Math.min(page, totalPages);
      const startIdx = (safePage - 1) * pageSize;
      const paged = filtered.slice(startIdx, startIdx + pageSize);

      return (<>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>Assets — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>Native and IBC on-chain token supplies from bank module.</p>
          </div>
        </div>

        <div className="cards gov-stats">
          <Card k="Total assets" v={items.length} hint="Active on-chain denoms" />
          <Card k="Native & Factory" v={nativeCnt} hint={C.chainId} />
          <Card k="IBC Assets" v={ibcCnt} hint="Cross-chain denominations" />
        </div>

        <input
          className="gov-search"
          style={{ marginBottom: 14, width: '100%' }}
          value={q}
          onChange={e => { setQ(e.target.value); setPage(1); }}
          placeholder="Search asset symbol, name, or ibc/ denom..."
        />

        <Table
          head={['Asset', 'Type', 'Total Supply', 'Base Denom']}
          rows={paged.map(a => [
            <span key="s"><b>{a.symbol}</b> <small className="muted">{a.name !== a.symbol ? `(${a.name})` : ''}</small></span>,
            <span key="k" className={a.kind === 'Native' ? 'pill ok' : 'card-badge'}>{a.kind}</span>,
            <span key="am" className="mono">{fmt(a.amount, a.decimals)} {a.symbol}</span>,
            <span key="d" className="mono muted">{a.denom.length > 28 ? short(a.denom, 12) : a.denom} <Copy text={a.denom} /></span>,
          ])}
        />

        {filtered.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 10, flexWrap: 'wrap' }}>
            <span className="muted" style={{ fontSize: 13 }}>
              Showing {startIdx + 1}–{Math.min(startIdx + pageSize, filtered.length)} of {filtered.length}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="stake-btn ghost"
                style={{ padding: '5px 12px', fontSize: 12 }}
                disabled={safePage <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                ← Prev
              </button>
              <span className="mono" style={{ fontSize: 12, padding: '0 6px' }}>
                Page {safePage} / {totalPages}
              </span>
              <button
                className="stake-btn ghost"
                style={{ padding: '5px 12px', fontSize: 12 }}
                disabled={safePage >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </>);
    }}</Load>
  );
}

export function Parameters() {
  const { chain } = useParams();

  const s = useApi(async () => {
    const [staking, slashing, dist, mint, inflation, govV1] = await Promise.all([
      api('/cosmos/staking/v1beta1/params').catch(() => null),
      api('/cosmos/slashing/v1beta1/params').catch(() => null),
      api('/cosmos/distribution/v1beta1/params').catch(() => null),
      api('/cosmos/mint/v1beta1/params').catch(() => null),
      api('/cosmos/mint/v1beta1/inflation').catch(() => null),
      api('/cosmos/gov/v1/params/voting').catch(() => null),
    ]);
    return {
      staking: staking?.params || {},
      slashing: slashing?.params || {},
      dist: dist?.params || {},
      mint: mint?.params || {},
      inflation: inflation?.inflation || null,
      gov: govV1?.params || govV1?.voting_params || {},
    };
  }, [chain]);

  const pct = v => (v == null ? '—' : `${(Number(v) * 100).toFixed(2)}%`);
  const dur = v => {
    if (!v) return '—';
    const sec = parseInt(String(v).replace(/s$/i, ''), 10);
    if (!Number.isFinite(sec)) return String(v);
    if (sec >= 86400) return `${(sec / 86400).toFixed(1).replace(/\.0$/, '')} days`;
    if (sec >= 3600) return `${(sec / 3600).toFixed(1).replace(/\.0$/, '')} hours`;
    return `${sec}s`;
  };

  return (
    <Load s={s}>{({ staking, slashing, dist, mint, inflation, gov }) => (
      <>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>Chain Parameters — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>Live consensus, staking, slashing, minting, and governance rules.</p>
          </div>
        </div>

        <div className="params-grid">
          <div className="card">
            <div className="card-top"><small>Staking</small><span className="card-badge">x/staking</span></div>
            <div className="param-row"><span>Unbonding Time</span><b>{dur(staking.unbonding_time)}</b></div>
            <div className="param-row"><span>Max Validators</span><b>{staking.max_validators ?? '—'}</b></div>
            <div className="param-row"><span>Max Entries</span><b>{staking.max_entries ?? '—'}</b></div>
            <div className="param-row"><span>Bond Denom</span><code>{staking.bond_denom || C.denom}</code></div>
            <div className="param-row"><span>Min Commission</span><b>{pct(staking.min_commission_rate)}</b></div>
          </div>

          <div className="card">
            <div className="card-top"><small>Slashing</small><span className="card-badge">x/slashing</span></div>
            <div className="param-row"><span>Signed Blocks Window</span><b>{slashing.signed_blocks_window ?? '—'}</b></div>
            <div className="param-row"><span>Min Signed / Window</span><b>{pct(slashing.min_signed_per_window)}</b></div>
            <div className="param-row"><span>Downtime Jail Duration</span><b>{dur(slashing.downtime_jail_duration)}</b></div>
            <div className="param-row"><span>Slash Double Sign</span><b>{pct(slashing.slash_fraction_double_sign)}</b></div>
            <div className="param-row"><span>Slash Downtime</span><b>{pct(slashing.slash_fraction_downtime)}</b></div>
          </div>

          <div className="card">
            <div className="card-top"><small>Mint &amp; Distribution</small><span className="card-badge">x/mint · x/dist</span></div>
            <div className="param-row"><span>Current Inflation</span><b>{pct(inflation)}</b></div>
            <div className="param-row"><span>Inflation Max / Min</span><b>{pct(mint.inflation_max)} / {pct(mint.inflation_min)}</b></div>
            <div className="param-row"><span>Goal Bonded</span><b>{pct(mint.goal_bonded)}</b></div>
            <div className="param-row"><span>Blocks / Year</span><b>{mint.blocks_per_year ? Number(mint.blocks_per_year).toLocaleString() : '—'}</b></div>
            <div className="param-row"><span>Community Tax</span><b>{pct(dist.community_tax)}</b></div>
          </div>

          <div className="card">
            <div className="card-top"><small>Governance</small><span className="card-badge">x/gov</span></div>
            <div className="param-row"><span>Voting Period</span><b>{dur(gov.voting_period)}</b></div>
            <div className="param-row"><span>Quorum</span><b>{pct(gov.quorum)}</b></div>
            <div className="param-row"><span>Threshold</span><b>{pct(gov.threshold)}</b></div>
            <div className="param-row"><span>Veto Threshold</span><b>{pct(gov.veto_threshold)}</b></div>
            <div className="param-row"><span>Max Deposit Period</span><b>{dur(gov.max_deposit_period)}</b></div>
          </div>
        </div>
      </>
    )}</Load>
  );
}

export function Contracts() {
  const { chain } = useParams();
  const [tab, setTab] = useState('contracts');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [queryModal, setQueryModal] = useState(null);
  const [queryJson, setQueryJson] = useState('{"pool":{}}');
  const [queryResult, setQueryResult] = useState(null);
  const [queryBusy, setQueryBusy] = useState(false);

  const s = useApi(async () => {
    let codesRes;
    try {
      codesRes = await api('/cosmwasm/wasm/v1/code?pagination.limit=30&pagination.reverse=true');
    } catch (err) {
      return { unsupported: true, error: err instanceof Error ? err.message : String(err), codes: [], contracts: [] };
    }
    const codes = codesRes?.code_infos || [];
    const contractGroups = await Promise.all(
      codes.map(async code => {
        const cid = String(code.code_id || '');
        const listRes = await api(`/cosmwasm/wasm/v1/code/${cid}/contracts?pagination.limit=50`).catch(() => ({ contracts: [] }));
        const addrs = listRes?.contracts || [];
        const infos = await Promise.all(
          addrs.map(addr =>
            api(`/cosmwasm/wasm/v1/contract/${addr}`)
              .then(r => ({
                address: addr,
                codeId: cid,
                label: r?.contract_info?.label || 'Contract',
                creator: r?.contract_info?.creator || code.creator || '',
                admin: r?.contract_info?.admin || '',
                createdHeight: r?.contract_info?.created?.block_height || '—',
              }))
              .catch(() => ({ address: addr, codeId: cid, label: 'Contract', creator: code.creator || '', admin: '', createdHeight: '—' })),
          ),
        );
        return infos;
      }),
    );
    const contracts = contractGroups.flat().sort((a, b) => (Number(b.createdHeight) || 0) - (Number(a.createdHeight) || 0));
    return { unsupported: false, codes, contracts };
  }, [chain]);

  const runSmartQuery = async e => {
    e.preventDefault();
    if (!queryModal) return;
    setQueryBusy(true);
    setQueryResult(null);
    try {
      JSON.parse(queryJson);
      const b64 = btoa(unescape(encodeURIComponent(queryJson)));
      const res = await api(`/cosmwasm/wasm/v1/contract/${queryModal.address}/smart/${encodeURIComponent(b64)}`);
      setQueryResult({ ok: true, data: JSON.stringify(res?.data ?? res, null, 2) });
    } catch (err) {
      setQueryResult({ ok: false, data: err instanceof Error ? err.message : String(err) });
    } finally {
      setQueryBusy(false);
    }
  };

  return (
    <Load s={s}>{({ unsupported, codes, contracts }) => {
      if (unsupported) {
        return (
          <div className="card" style={{ padding: 26 }}>
            <h2 style={{ marginTop: 0 }}>CosmWasm Contracts — {C.name}</h2>
            <p className="muted" style={{ marginBottom: 0 }}>CosmWasm (<code>/cosmwasm/wasm/v1</code>) is not enabled on this network.</p>
          </div>
        );
      }

      const creators = new Set(contracts.map(c => c.creator).filter(Boolean)).size;
      const needle = q.trim().toLowerCase();
      const filteredContracts = contracts.filter(c =>
        !needle ||
        c.label.toLowerCase().includes(needle) ||
        c.address.toLowerCase().includes(needle) ||
        c.creator.toLowerCase().includes(needle) ||
        c.codeId.includes(needle),
      );
      const filteredCodes = codes.filter(code =>
        !needle ||
        String(code.code_id || '').includes(needle) ||
        (code.creator || '').toLowerCase().includes(needle) ||
        (code.data_hash || '').toLowerCase().includes(needle),
      );

      const pageSize = 20;
      const totalItems = tab === 'contracts' ? filteredContracts.length : filteredCodes.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      const safePage = Math.min(page, totalPages);
      const startIdx = (safePage - 1) * pageSize;
      const pagedContracts = filteredContracts.slice(startIdx, startIdx + pageSize);
      const pagedCodes = filteredCodes.slice(startIdx, startIdx + pageSize);

      return (<>
        <div className="gov-head">
          <div>
            <h2 style={{ margin: 0 }}>CosmWasm Contracts — {C.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>Inspect deployed smart contracts, Code IDs, and run live smart queries.</p>
          </div>
        </div>

        <div className="cards gov-stats">
          <Card k="Contracts" v={contracts.length} hint="Deployed instances" />
          <Card k="Uploaded Code" v={codes.length} hint="Stored Wasm Code IDs" />
          <Card k="Contract Creators" v={creators} hint="Unique deployer addresses" />
        </div>

        <div className="tabs">
          <button className={tab === 'contracts' ? 'on' : ''} onClick={() => { setTab('contracts'); setPage(1); }}>Contracts ({contracts.length})</button>
          <button className={tab === 'codes' ? 'on' : ''} onClick={() => { setTab('codes'); setPage(1); }}>Code IDs ({codes.length})</button>
        </div>

        <input
          className="gov-search"
          style={{ marginBottom: 14, width: '100%' }}
          value={q}
          onChange={e => { setQ(e.target.value); setPage(1); }}
          placeholder="Search label, contract address, creator, or code ID..."
        />

        {tab === 'contracts' ? (
          <Table
            head={['Contract', 'Creator', 'Code', 'Init Block', 'Query']}
            rows={pagedContracts.map(c => [
              <div key="l">
                <Link to={to('/contracts/' + c.address)} style={{ color: 'var(--ac)', fontWeight: 700 }}>{c.label}</Link>
                <div className="val-addr mono">{short(c.address, 12)} <Copy text={c.address} /></div>
              </div>,
              <Link key="cr" className="mono" to={to('/account/' + c.creator)}>{short(c.creator, 8)}</Link>,
              <span key="cd" className="card-badge">#{c.codeId}</span>,
              c.createdHeight !== '—' ? <Link key="bh" to={to('/block/' + c.createdHeight)}>#{c.createdHeight}</Link> : '—',
              <button
                key="qr"
                className="stake-btn ghost"
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => { setQueryModal(c); setQueryResult(null); }}
              >
                Query
              </button>,
            ])}
          />
        ) : (
          <Table
            head={['Code ID', 'Creator', 'Checksum']}
            rows={pagedCodes.map(code => [
              <span key="id" className="card-badge">#{code.code_id}</span>,
              <Link key="cr" className="mono" to={to('/account/' + code.creator)}>{short(code.creator, 10)}</Link>,
              <span key="ch" className="mono muted">{short(code.data_hash, 14)} <Copy text={code.data_hash} /></span>,
            ])}
          />
        )}

        {totalItems > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 10, flexWrap: 'wrap' }}>
            <span className="muted" style={{ fontSize: 13 }}>
              Showing {startIdx + 1}–{Math.min(startIdx + pageSize, totalItems)} of {totalItems}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="stake-btn ghost"
                style={{ padding: '5px 12px', fontSize: 12 }}
                disabled={safePage <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                ← Prev
              </button>
              <span className="mono" style={{ fontSize: 12, padding: '0 6px' }}>
                Page {safePage} / {totalPages}
              </span>
              <button
                className="stake-btn ghost"
                style={{ padding: '5px 12px', fontSize: 12 }}
                disabled={safePage >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              >
                Next →
              </button>
            </div>
          </div>
        )}

        {queryModal && (
          <div className="modal" onClick={() => setQueryModal(null)}>
            <div className="sheet" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
              <button className="x" onClick={() => setQueryModal(null)} aria-label="Close">✕</button>
              <h3 style={{ marginTop: 0 }}>Smart Query — {queryModal.label}</h3>
              <p className="mono muted" style={{ fontSize: 12, marginTop: -6 }}>{queryModal.address}</p>
              <form onSubmit={runSmartQuery} style={{ flexDirection: 'column', gap: 10, padding: 12 }}>
                <textarea
                  className="mono"
                  style={{ width: '100%', minHeight: 90, background: 'transparent', border: 0, color: 'var(--tx)', outline: 'none' }}
                  value={queryJson}
                  onChange={e => setQueryJson(e.target.value)}
                />
                <button type="submit" disabled={queryBusy}>{queryBusy ? 'Querying…' : 'Run Smart Query'}</button>
              </form>
              {queryResult && (
                <pre className={queryResult.ok ? '' : 'err'} style={{ marginTop: 12, maxHeight: 240 }}>
                  {queryResult.data}
                </pre>
              )}
            </div>
          </div>
        )}
      </>);
    }}</Load>
  );
}

export function ContractDetail() {
  const { addr } = useParams();
  const to = p => '/' + C.id + p;
  const [tab, setTab] = useState('txs');
  const [queryJson, setQueryJson] = useState('{\n  "token_info": {}\n}');
  const [queryResult, setQueryResult] = useState(null);
  const [queryBusy, setQueryBusy] = useState(false);

  const s = useApi(async () => {
    need(addr, /^[a-z0-9]{20,90}$/i);
    const infoRes = await api(`/cosmwasm/wasm/v1/contract/${addr}`);
    const info = infoRes?.contract_info || {};
    const [codeRes, balRes, histRes, stateRes, txRes] = await Promise.all([
      info.code_id ? api(`/cosmwasm/wasm/v1/code/${info.code_id}`).catch(() => null) : Promise.resolve(null),
      api(`/cosmos/bank/v1beta1/balances/${addr}`).catch(() => ({ balances: [] })),
      api(`/cosmwasm/wasm/v1/contract/${addr}/history`).catch(() => ({ entries: [] })),
      api(`/cosmwasm/wasm/v1/contract/${addr}/state?pagination.limit=50`).catch(() => ({ models: [] })),
      api(`/cosmos/tx/v1beta1/txs?events=${encodeURIComponent(`wasm._contract_address='${addr}'`)}&order_by=ORDER_BY_DESC&pagination.limit=25`)
        .catch(() => api(`/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`wasm._contract_address='${addr}'`)}&order_by=ORDER_BY_DESC&pagination.limit=25`).catch(() => ({ tx_responses: [] }))),
    ]);
    return {
      info,
      checksum: codeRes?.code_info?.data_hash || '',
      balances: balRes?.balances || [],
      history: histRes?.entries || [],
      models: stateRes?.models || [],
      txs: txRes?.tx_responses || [],
    };
  }, [addr]);

  const runSmartQuery = async (e) => {
    e.preventDefault();
    setQueryBusy(true);
    setQueryResult(null);
    try {
      const encoded = btoa(unescape(encodeURIComponent(queryJson)));
      const res = await api(`/cosmwasm/wasm/v1/contract/${addr}/smart/${encoded}`);
      setQueryResult({ ok: true, data: JSON.stringify(res?.data ?? res, null, 2) });
    } catch (err) {
      setQueryResult({ ok: false, data: err?.message || String(err) });
    } finally {
      setQueryBusy(false);
    }
  };

  const decodeHexKey = (hex) => {
    try {
      const bytes = (hex || '').match(/.{1,2}/g)?.map(b => parseInt(b, 16)) || [];
      const text = new TextDecoder().decode(new Uint8Array(bytes));
      return /^[\x20-\x7E]+$/.test(text) ? text : `0x${hex}`;
    } catch {
      return hex;
    }
  };

  const decodeB64Val = (b64) => {
    try {
      const text = atob(b64 || '');
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    } catch {
      return b64;
    }
  };

  return (
    <Load s={s}>{({ info, checksum, balances, history, models, txs }) => {
      const events = txs.flatMap(tx =>
        (tx.events || [])
          .filter(ev => ev.type === 'wasm' || (ev.attributes || []).some(a => a.value === addr))
          .map((ev, idx) => ({ txhash: tx.txhash, height: tx.height, timestamp: tx.timestamp, type: ev.type, attrs: ev.attributes || [], idx }))
      );

      return (<>
        <div className="crumbs">
          <Link to={to('/contracts')}>Contracts</Link> / <span>{info.label || short(addr, 12)}</span>
        </div>

        <div className="card" style={{ padding: 22, marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>📄 {info.label || 'CosmWasm Contract'}</h2>
            <Pill ok label={`Code #${info.code_id || '—'}`} />
          </div>
          <div className="kv">
            <div>Contract address</div>
            <div className="mono">{addr} <Copy text={addr} /></div>
            <div>Creator</div>
            <div className="mono">
              {info.creator ? <><Link to={to('/account/' + info.creator)}>{info.creator}</Link> <Copy text={info.creator} /></> : '—'}
            </div>
            <div>Admin</div>
            <div className="mono">
              {info.admin ? <><Link to={to('/account/' + info.admin)}>{info.admin}</Link> <Copy text={info.admin} /></> : <span className="muted">Immutable (no admin)</span>}
            </div>
            <div>Code ID</div>
            <div><Link to={to('/contracts')} className="mono">{info.code_id || '—'}</Link></div>
            <div>Initial block</div>
            <div>
              {info.created?.block_height
                ? <Link to={to('/block/' + info.created.block_height)} className="mono">{Number(info.created.block_height).toLocaleString()}</Link>
                : '—'}
            </div>
            <div>Code checksum</div>
            <div className="mono" style={{ wordBreak: 'break-all' }}>{checksum ? <>{checksum} <Copy text={checksum} /></> : '—'}</div>
          </div>
        </div>

        <div className="tabs" style={{ marginTop: 18, marginBottom: 14 }}>
          <button type="button" className={tab === 'txs' ? 'on' : ''} onClick={() => setTab('txs')}>Executed transactions ({txs.length})</button>
          <button type="button" className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')}>Contract events ({events.length})</button>
          <button type="button" className={tab === 'assets' ? 'on' : ''} onClick={() => setTab('assets')}>Assets ({balances.length})</button>
          <button type="button" className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>History ({history.length})</button>
          <button type="button" className={tab === 'state' ? 'on' : ''} onClick={() => setTab('state')}>State ({models.length})</button>
          <button type="button" className={tab === 'queries' ? 'on' : ''} onClick={() => setTab('queries')}>Queries</button>
        </div>

        {tab === 'txs' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 6px' }}>Executed transactions</h3>
            <p className="muted" style={{ fontSize: 12, margin: '0 0 14px' }}>
              Transactions retained by the current node. Older history may be unavailable; counts are not lifetime totals.
            </p>
            <Table
              head={['Status', 'Hash', 'Type', 'From', 'Height', 'When']}
              rows={txs.map(tx => {
                const sender = tx.tx?.body?.messages?.[0]?.sender || tx.tx?.body?.messages?.[0]?.from_address || '';
                return [
                  <Pill key="st" ok={tx.code === 0} label={tx.code === 0 ? 'Success' : 'Failed'} />,
                  <span key="h" className="mono"><Link to={to('/tx/' + tx.txhash)}>{short(tx.txhash, 10)}</Link> <Copy text={tx.txhash} /></span>,
                  <span key="t" className="tag">{types(tx)[0] || 'Execute Contract'}</span>,
                  sender ? <span key="fr" className="mono"><Link to={to('/account/' + sender)}>{short(sender, 8)}</Link> <Copy text={sender} /></span> : '—',
                  <Link key="ht" to={to('/block/' + tx.height)} className="mono">{tx.height}</Link>,
                  <span key="w" className="muted">{ago(tx.timestamp)}</span>,
                ];
              })}
              empty="No executed transactions found on this node."
            />
          </div>
        )}

        {tab === 'events' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Contract events</h3>
            <Table
              head={['Tx Hash', 'Height', 'Event Type', 'Attributes']}
              rows={events.map(ev => [
                <Link key="h" to={to('/tx/' + ev.txhash)} className="mono">{short(ev.txhash, 8)}</Link>,
                <Link key="ht" to={to('/block/' + ev.height)} className="mono">{ev.height}</Link>,
                <span key="tp" className="tag">{ev.type}</span>,
                <div key="at" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {ev.attrs.map((a, i) => (
                    <span key={i} className="tag mono" style={{ fontSize: 11 }}>{a.key}: {short(a.value || '', 28)}</span>
                  ))}
                </div>,
              ])}
              empty="No contract events recorded in retained transactions."
            />
          </div>
        )}

        {tab === 'assets' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Assets</h3>
            <Table
              head={['Denom', 'Amount']}
              rows={balances.map(b => [
                <span key="d" className="mono">{b.denom}</span>,
                <span key="a" className="mono">{b.denom === C.denom ? `${fmt(b.amount)} ${C.display}` : b.amount}</span>,
              ])}
              empty="Contract holds no native balances."
            />
          </div>
        )}

        {tab === 'history' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Code migration &amp; instantiation history</h3>
            <Table
              head={['Operation', 'Code ID', 'Block', 'Message']}
              rows={history.map((h, i) => [
                <span key="op" className="tag">{h.operation || '—'}</span>,
                <span key="cid" className="mono">#{h.code_id}</span>,
                <span key="blk" className="mono">{h.updated?.block_height ? <Link to={to('/block/' + h.updated.block_height)}>{h.updated.block_height}</Link> : '—'}</span>,
                <pre key="msg" style={{ margin: 0, maxHeight: 120, fontSize: 11 }}>{JSON.stringify(h.msg || {}, null, 2)}</pre>,
              ])}
              empty="No contract history entries."
            />
          </div>
        )}

        {tab === 'state' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 6px' }}>State ({models.length})</h3>
            <p className="muted" style={{ fontSize: 12.5, margin: '0 0 14px' }}>
              Stored key/value pairs. UTF-8 and JSON are decoded where possible; binary keys remain hex and binary values remain Base64.
            </p>
            {models.length === 0 ? (
              <p className="muted">No state keys returned.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {models.map((m, i) => (
                  <div key={i} style={{ padding: 14, border: '1px solid var(--line)', borderRadius: 12, background: 'var(--bg)' }}>
                    <div className="mono" style={{ fontWeight: 700, marginBottom: 8, wordBreak: 'break-all' }}>{decodeHexKey(m.key)}</div>
                    <pre style={{ margin: 0, maxHeight: 240, fontSize: 12, overflowX: 'auto' }}>{decodeB64Val(m.value)}</pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'queries' && (
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 12px' }}>Smart Query</h3>
            <form onSubmit={runSmartQuery} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <textarea
                className="mono"
                style={{ width: '100%', minHeight: 110, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 8, padding: 10, color: 'var(--tx)', outline: 'none' }}
                value={queryJson}
                onChange={e => setQueryJson(e.target.value)}
              />
              <div>
                <button type="submit" className="btn" disabled={queryBusy}>{queryBusy ? 'Querying…' : 'Run Smart Query'}</button>
              </div>
            </form>
            {queryResult && (
              <pre className={queryResult.ok ? '' : 'err'} style={{ marginTop: 12, maxHeight: 320 }}>
                {queryResult.data}
              </pre>
            )}
          </div>
        )}
      </>);
    }}</Load>
  );
}