import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GasPrice } from '@cosmjs/stargate';
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate';
import {
  AlertCircle,
  ArrowUpDown,
  Award,
  Box,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  ExternalLink,
  Info,
  Network,
  PieChart,
  Search,
  Send,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { chains, fetchWithFallback, withEndpointFallback } from '../lib.js';
import { useKeplr } from '../keplr.jsx';

export const DEFI_EXCLUDED_CHAIN_IDS = ['luxa-1'];

const NETWORKS = chains
  .filter(chain => !DEFI_EXCLUDED_CHAIN_IDS.includes(chain.chainId))
  .map(chain => ({
    id: chain.id,
    chainId: chain.chainId,
    name: chain.name,
    type: chain.type || (chain.chainId === 'provider' ? 'testnet' : 'mainnet'),
    logo: chain.logo || `/logos/${chain.id}.png`,
    denom: chain.denom,
    symbol: chain.display,
    decimals: chain.decimals ?? 6,
    gasPrice: `${chain.gasPriceStep?.average ?? 0.025}${chain.denom}`,
    chain,
  }));

const NETWORK_BY_CHAIN_ID = new Map(NETWORKS.map(network => [network.chainId, network]));
const DEFAULT_CHAIN_ID = NETWORKS[0]?.chainId || 'cosmoshub-4';
const EMPTY_BALANCES = { available: '0', staked: '0', rewards: '0', rewardValidators: [], byDenom: {}, coins: [] };
const SKIP_API = 'https://api.skip.build';

function toBaseUnits(value, decimals) {
  const match = /^(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(String(value).trim());
  if (!match) throw new Error('Enter a valid token amount.');
  const whole = match[1] || '0';
  const fraction = match[2] ?? match[3] ?? '';
  if (fraction.length > decimals) {
    throw new Error(`This token supports up to ${decimals} decimal places.`);
  }
  return (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')).toString();
}

function decimalToBaseUnits(value, decimals) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value || '0'));
  if (!match) throw new Error('The network returned an invalid reward amount.');
  const fraction = (match[2] || '').slice(0, decimals).padEnd(decimals, '0');
  return (BigInt(match[1]) * 10n ** BigInt(decimals) + BigInt(fraction || '0')).toString();
}

function formatUnits(value, decimals, fractionDigits = 4) {
  const amount = BigInt(value || '0');
  const base = 10n ** BigInt(decimals);
  const whole = amount / base;
  const fraction = (amount % base).toString().padStart(decimals, '0').slice(0, fractionDigits).replace(/0+$/, '');
  return `${whole.toLocaleString('en-US')}${fraction ? `.${fraction}` : ''}`;
}

function tokenKey(token) {
  return `${token.chainId}:${token.denom}`;
}

async function responseJson(response, label) {
  if (!response.ok) throw new Error(`${label} failed (HTTP ${response.status}).`);
  return response.json();
}

function normalizeSkipMessages(rawMsgs) {
  const encoder = new TextEncoder();
  return rawMsgs.map(message => {
    if (!message.msg_type_url || !message.msg) {
      throw new Error('Skip Go returned an invalid swap message.');
    }
    const parsedValue = typeof message.msg === 'string' ? JSON.parse(message.msg) : { ...message.msg };
    if (
      message.msg_type_url === '/cosmwasm.wasm.v1.MsgExecuteContract' &&
      parsedValue.msg &&
      !(parsedValue.msg instanceof Uint8Array)
    ) {
      const jsonStr = typeof parsedValue.msg === 'string' ? parsedValue.msg : JSON.stringify(parsedValue.msg);
      parsedValue.msg = encoder.encode(jsonStr);
    }
    return { typeUrl: message.msg_type_url, value: parsedValue };
  });
}

async function connectSigningClient(network, signer) {
  return withEndpointFallback(network.chain, 'rpc', endpoint =>
    SigningCosmWasmClient.connectWithSigner(endpoint, signer, {
      gasPrice: GasPrice.fromString(network.gasPrice),
    }),
  );
}

function TokenBadge({ symbol, logoUri, size = 26 }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [logoUri]);

  if (logoUri && !broken) {
    return (
      <img
        src={logoUri}
        alt={symbol}
        width={size}
        height={size}
        className="osmo-clean-logo"
        style={{ width: size, height: size }}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      className="osmo-clean-fallback"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.floor(size * 0.42)) }}
      aria-hidden="true"
    >
      {(symbol || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}

function NetworkDropdown({ networks, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onDocClick = event => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="osmo-net-wrap" ref={ref}>
      <button type="button" className="osmo-net-btn" onClick={() => setOpen(v => !v)} aria-expanded={open}>
        <TokenBadge symbol={selected.symbol} logoUri={selected.logo} size={22} />
        <span>{selected.name}</span>
        {selected.type === 'testnet' && <span className="osmo-testnet-pill">Testnet</span>}
        <ChevronDown size={15} />
      </button>

      {open && (
        <div className="osmo-net-menu" role="listbox">
          {networks.map(item => (
            <button
              key={item.chainId}
              type="button"
              className={`osmo-net-item ${item.chainId === selected.chainId ? 'is-active' : ''}`}
              onClick={() => {
                onSelect(item.chainId);
                setOpen(false);
              }}
            >
              <TokenBadge symbol={item.symbol} logoUri={item.logo} size={22} />
              <span className="osmo-net-item-name">{item.name}</span>
              {item.type === 'testnet' && <span className="osmo-testnet-pill">Testnet</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TokenPickerButton({ token, tokens, onSelect, label }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? tokens
      : tokens.filter(t => `${t.symbol} ${t.name} ${t.chainName}`.toLowerCase().includes(q));
    return list.slice(0, 100);
  }, [tokens, query]);

  return (
    <>
      <button
        type="button"
        className="osmo-token-pill-btn"
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
        aria-label={label}
      >
        {token ? (
          <>
            <TokenBadge symbol={token.symbol} logoUri={token.logoUri} size={28} />
            <span className="osmo-token-pill-label">
              <strong>{token.symbol}</strong>
              <small>{token.chainName}</small>
            </span>
          </>
        ) : (
          <span>Select</span>
        )}
        <ChevronDown size={16} />
      </button>

      {open && (
        <div className="osmo-modal-bg" onClick={() => setOpen(false)}>
          <div className="osmo-modal-box" onClick={e => e.stopPropagation()}>
            <div className="osmo-modal-top">
              <h3>{label}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close">
                <X size={17} />
              </button>
            </div>
            <div className="osmo-modal-search">
              <Search size={15} />
              <input
                type="search"
                autoFocus
                placeholder="Search symbol or network…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
            </div>
            <div className="osmo-modal-list">
              {filtered.length === 0 ? (
                <p className="osmo-muted">No tokens found.</p>
              ) : (
                filtered.map(item => (
                  <button
                    key={tokenKey(item)}
                    type="button"
                    className={`osmo-modal-row ${token && tokenKey(token) === tokenKey(item) ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                  >
                    <TokenBadge symbol={item.symbol} logoUri={item.logoUri} size={28} />
                    <div>
                      <strong>{item.symbol}</strong>
                      <span>{item.name} · {item.chainName}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function CosmosDeFiHub({ initialChainId = DEFAULT_CHAIN_ID }) {
  const navigate = useNavigate();
  const { acct, msg: walletMessage } = useKeplr();
  const [selectedChainId, setSelectedChainId] = useState(() =>
    NETWORK_BY_CHAIN_ID.has(initialChainId) ? initialChainId : DEFAULT_CHAIN_ID
  );
  const network = NETWORK_BY_CHAIN_ID.get(selectedChainId) || NETWORK_BY_CHAIN_ID.get(DEFAULT_CHAIN_ID);
  const walletAddress = acct?.provider === 'keplr' && acct.id === network.id ? acct.address : '';

  const [balances, setBalances] = useState(EMPTY_BALANCES);
  const [validators, setValidators] = useState([]);
  const [selectedValoper, setSelectedValoper] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [activeTab, setActiveTab] = useState('trade');
  const [tradeMode, setTradeMode] = useState('swap');
  const [transaction, setTransaction] = useState({ loading: false, error: '', hash: '', chainId: '' });
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  const [skipTokens, setSkipTokens] = useState([]);
  const [reachableTokens, setReachableTokens] = useState([]);
  const [reachableLoading, setReachableLoading] = useState(false);
  const [reachableError, setReachableError] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [fromToken, setFromToken] = useState(null);
  const [toToken, setToToken] = useState(null);
  const [swapAmount, setSwapAmount] = useState('');
  const [swapQuote, setSwapQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [slippage, setSlippage] = useState('1');

  const [recipient, setRecipient] = useState('');
  const [sendDenom, setSendDenom] = useState(network.denom);
  const [sendAmount, setSendAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [delegateAmount, setDelegateAmount] = useState('');

  useEffect(() => {
    if (NETWORK_BY_CHAIN_ID.has(initialChainId)) {
      setSelectedChainId(initialChainId);
    }
  }, [initialChainId]);

  useEffect(() => {
    setTransaction({ loading: false, error: '', hash: '', chainId: '' });
    setSwapAmount('');
    setSwapQuote(null);
    setSendDenom(network.denom);
    setSendAmount('');
    setDelegateAmount('');
  }, [network]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadChainData() {
      setDataLoading(true);
      setDataError('');
      setValidators([]);
      setBalances(EMPTY_BALANCES);

      const request = async path => responseJson(
        await fetchWithFallback(network.chain, 'lcd', path, { signal: controller.signal }),
        'LCD request',
      );

      try {
        const validatorData = await request('/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=200');
        const nextValidators = (validatorData.validators || []).slice().sort((a, b) => {
          const aTokens = BigInt(a.tokens || '0');
          const bTokens = BigInt(b.tokens || '0');
          return aTokens > bTokens ? -1 : aTokens < bTokens ? 1 : 0;
        });
        if (!active) return;
        setValidators(nextValidators);
        setSelectedValoper(current =>
          nextValidators.some(v => v.operator_address === current)
            ? current
            : nextValidators[0]?.operator_address || ''
        );

        if (!walletAddress) return;

        const [bankData, delegationData, rewardData] = await Promise.all([
          request(`/cosmos/bank/v1beta1/balances/${walletAddress}?pagination.limit=200`),
          request(`/cosmos/staking/v1beta1/delegations/${walletAddress}`),
          request(`/cosmos/distribution/v1beta1/delegators/${walletAddress}/rewards`),
        ]);
        if (!active) return;

        const coins = bankData.balances || [];
        const byDenom = Object.fromEntries(coins.map(coin => [coin.denom, coin.amount]));
        const staked = (delegationData.delegation_responses || []).reduce(
          (sum, delegation) => sum + BigInt(delegation.balance?.amount || '0'),
          0n,
        );
        const nativeReward = (rewardData.total || []).find(coin => coin.denom === network.denom);
        const rewardValidators = (rewardData.rewards || [])
          .filter(item => Array.isArray(item.reward) && item.reward.length > 0)
          .map(item => item.validator_address);

        setBalances({
          available: byDenom[network.denom] || '0',
          staked: staked.toString(),
          rewards: nativeReward ? decimalToBaseUnits(nativeReward.amount, network.decimals) : '0',
          rewardValidators,
          byDenom,
          coins,
        });
      } catch (error) {
        if (active && error.name !== 'AbortError') {
          setDataError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (active) setDataLoading(false);
      }
    }

    loadChainData();
    return () => {
      active = false;
      controller.abort();
    };
  }, [network, walletAddress, refreshVersion]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setCatalogLoading(true);
    setCatalogError('');
    setSkipTokens([]);
    setFromToken(null);
    setToToken(null);
    setSwapQuote(null);

    async function loadCatalog() {
      try {
        const testnetParam = network.chainId === 'provider' ? '&only_testnets=true' : '';
        const assetParam = network.chainId === 'provider' ? '?only_testnets=true' : '';
        const [chainsResponse, assetsResponse] = await Promise.all([
          fetch(`${SKIP_API}/v2/info/chains?include_evm=false&include_svm=false${testnetParam}`, { signal: controller.signal }),
          fetch(`${SKIP_API}/v2/fungible/assets${assetParam}`, { signal: controller.signal }),
        ]);
        const [chainsData, assetsData] = await Promise.all([
          responseJson(chainsResponse, 'Skip Go chain catalog'),
          responseJson(assetsResponse, 'Skip Go asset catalog'),
        ]);
        if (!active) return;

        const chainMap = Object.fromEntries((chainsData.chains || []).map(chain => [chain.chain_id, chain]));
        const tokens = [];
        Object.entries(assetsData.chain_to_assets_map || {}).forEach(([chainId, assetGroup]) => {
          const chainMeta = chainMap[chainId];
          if (!chainMeta) return;
          (assetGroup.assets || []).forEach(asset => {
            if (typeof asset.symbol !== 'string' || !asset.symbol.trim() || !asset.denom) return;
            const decimals = Number(asset.decimals);
            tokens.push({
              chainId,
              chainName: chainMeta.pretty_name || chainMeta.chain_name || chainId,
              denom: asset.denom,
              symbol: asset.symbol,
              name: asset.name || asset.symbol,
              decimals: Number.isInteger(decimals) && decimals >= 0 ? decimals : 6,
              logoUri: asset.logo_uri || chainMeta.logo_uri || '',
            });
          });
        });

        if (!tokens.length) throw new Error('Skip Go returned no assets for this network.');

        const sourceTokens = tokens.filter(token => token.chainId === network.chainId);
        const defaultFrom = sourceTokens.find(token => token.denom === network.denom) || sourceTokens[0];
        setSkipTokens(tokens);
        setFromToken(defaultFrom || null);
      } catch (error) {
        if (active && error.name !== 'AbortError') {
          setCatalogError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (active) setCatalogLoading(false);
      }
    }

    loadCatalog();
    return () => {
      active = false;
      controller.abort();
    };
  }, [network]);

  useEffect(() => {
    if (!fromToken) {
      setReachableTokens([]);
      setReachableLoading(false);
      setReachableError('');
      setToToken(null);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    async function loadReachableDestinations() {
      setReachableLoading(true);
      setReachableError('');

      try {
        const response = await fetch(`${SKIP_API}/v2/fungible/assets_from_source`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            source_asset_denom: fromToken.denom,
            source_asset_chain_id: fromToken.chainId,
            allow_multi_tx: true,
            include_swaps: true,
          }),
        });

        if (!response.ok) {
          throw new Error(`Skip Go destination lookup failed (HTTP ${response.status}).`);
        }

        const data = await response.json();
        const validKeys = new Set();
        Object.entries(data.dest_assets || {}).forEach(([destChainId, group]) => {
          (group.assets || []).forEach(asset => {
            if (asset.denom) validKeys.add(`${destChainId}:${asset.denom}`);
          });
        });

        const filtered = skipTokens.filter(token => validKeys.has(tokenKey(token)));
        if (!active) return;

        setReachableTokens(filtered);
        setToToken(current => {
          if (filtered.length === 0) return null;
          if (current && validKeys.has(tokenKey(current))) return current;
          return filtered[0];
        });
      } catch (error) {
        if (!active || error.name === 'AbortError') return;
        setReachableTokens([]);
        setToToken(null);
        setReachableError(error instanceof Error ? error.message : String(error));
      } finally {
        if (active) setReachableLoading(false);
      }
    }

    loadReachableDestinations();
    return () => {
      active = false;
      controller.abort();
    };
  }, [fromToken, skipTokens]);

  const sourceTokensList = useMemo(
    () => skipTokens.filter(token => token.chainId === network.chainId),
    [skipTokens, network.chainId],
  );
  const sourceBalance = fromToken ? balances.byDenom[fromToken.denom] || '0' : '0';
  const sendToken = skipTokens.find(token => token.chainId === network.chainId && token.denom === sendDenom);
  const sendDecimals = sendToken?.decimals ?? network.decimals;
  const sendSymbol = sendToken?.symbol || network.symbol;
  const numericSlippage = Number(slippage);
  const estimatedOutput = swapQuote && toToken
    ? formatUnits(swapQuote.amount_out || '0', toToken.decimals, 6)
    : '0';
  const transactionNetwork = NETWORK_BY_CHAIN_ID.get(transaction.chainId);

  useEffect(() => {
    const amount = swapAmount.trim();
    if (!amount || !fromToken || !toToken || tokenKey(fromToken) === tokenKey(toToken)) {
      setSwapQuote(null);
      setQuoteError('');
      setQuoteLoading(false);
      return undefined;
    }

    let amountIn;
    try {
      amountIn = toBaseUnits(amount, fromToken.decimals);
      if (BigInt(amountIn) <= 0n) throw new Error('Enter an amount greater than zero.');
    } catch (error) {
      setSwapQuote(null);
      setQuoteError(error.message);
      setQuoteLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setQuoteLoading(true);
      setQuoteError('');
      setSwapQuote(null);
      try {
        const response = await fetch(`${SKIP_API}/v2/fungible/route`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            source_asset_denom: fromToken.denom,
            source_asset_chain_id: fromToken.chainId,
            dest_asset_denom: toToken.denom,
            dest_asset_chain_id: toToken.chainId,
            amount_in: amountIn,
            allow_multi_tx: false,
            smart_relay: true,
          }),
        });
        const route = await responseJson(response, 'Skip Go quote');
        if (!route.amount_out) throw new Error(route.error?.message || 'No swap route is available for this pair.');
        if (!controller.signal.aborted) setSwapQuote(route);
      } catch (error) {
        if (!controller.signal.aborted) {
          setQuoteError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (!controller.signal.aborted) setQuoteLoading(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fromToken, swapAmount, toToken]);

  const updateNetwork = chainId => {
    const target = NETWORK_BY_CHAIN_ID.get(chainId);
    if (!target) return;
    setSelectedChainId(chainId);
    navigate(`/${target.id}/defi`);
  };

  const handleFlipTokens = () => {
    if (!fromToken || !toToken) return;
    const targetNetwork = NETWORK_BY_CHAIN_ID.get(toToken.chainId);
    if (targetNetwork && targetNetwork.chainId !== network.chainId) {
      setSelectedChainId(targetNetwork.chainId);
      navigate(`/${targetNetwork.id}/defi`);
    }
    const prevFrom = fromToken;
    setFromToken(toToken);
    setToToken(prevFrom);
    setSwapAmount('');
    setSwapQuote(null);
  };

  const handleUseMaxSource = () => {
    if (!fromToken) return;
    const raw = BigInt(sourceBalance || '0');
    const feeReserve = fromToken.denom === network.denom ? 15000n : 0n;
    const usable = raw > feeReserve ? raw - feeReserve : 0n;
    setSwapAmount(formatUnits(usable.toString(), fromToken.decimals, fromToken.decimals).replace(/,/g, ''));
  };

  const executeSwap = async event => {
    event.preventDefault();
    if (!swapQuote || !fromToken || !toToken || !walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Connect Keplr from the top navigation bar first.');
      if (!Number.isFinite(numericSlippage) || numericSlippage <= 0 || numericSlippage > 50) {
        throw new Error('Slippage must be greater than 0% and no more than 50%.');
      }

      const rawAmount = toBaseUnits(swapAmount, fromToken.decimals);
      if (BigInt(rawAmount) > BigInt(sourceBalance)) {
        throw new Error(`Insufficient ${fromToken.symbol} balance on ${network.name}.`);
      }

      const sourceNetwork = NETWORK_BY_CHAIN_ID.get(fromToken.chainId);
      if (!sourceNetwork || sourceNetwork.chainId !== network.chainId) {
        throw new Error('Select a source token from the currently selected network.');
      }

      const requiredChainIds = Array.isArray(swapQuote.required_chain_addresses)
        ? swapQuote.required_chain_addresses.filter(chainId => typeof chainId === 'string')
        : [fromToken.chainId, toToken.chainId];
      const allChainIds = [...new Set([fromToken.chainId, toToken.chainId, ...requiredChainIds])];
      await window.keplr.enable(allChainIds);

      const sourceSigner = window.keplr.getOfflineSigner(fromToken.chainId);
      const [sourceAccount] = await sourceSigner.getAccounts();
      if (!sourceAccount?.address) throw new Error('Keplr did not return an account.');

      const accountByChain = new Map([[fromToken.chainId, sourceAccount.address]]);
      for (const chainId of allChainIds) {
        if (accountByChain.has(chainId)) continue;
        const signer = window.keplr.getOfflineSigner(chainId);
        const [account] = await signer.getAccounts();
        if (!account?.address) throw new Error(`Keplr did not return an account for ${chainId}.`);
        accountByChain.set(chainId, account.address);
      }

      const messageResponse = await fetch(`${SKIP_API}/v2/fungible/msgs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_asset_denom: swapQuote.source_asset_denom,
          source_asset_chain_id: swapQuote.source_asset_chain_id,
          dest_asset_denom: swapQuote.dest_asset_denom,
          dest_asset_chain_id: swapQuote.dest_asset_chain_id,
          amount_in: swapQuote.amount_in,
          amount_out: swapQuote.amount_out,
          address_list: requiredChainIds.map(chainId => accountByChain.get(chainId)),
          operations: swapQuote.operations,
          slippage_tolerance_percent: String(numericSlippage),
        }),
      });
      const messageData = await responseJson(messageResponse, 'Skip Go transaction preparation');
      const cosmosTx = messageData.txs?.[0]?.cosmos_tx;
      if (!cosmosTx || !Array.isArray(cosmosTx.msgs) || cosmosTx.msgs.length === 0) {
        throw new Error(messageData.message || 'Skip Go did not return any swap messages.');
      }

      const messages = normalizeSkipMessages(cosmosTx.msgs);
      client = await connectSigningClient(sourceNetwork, sourceSigner);
      const result = await client.signAndBroadcast(sourceAccount.address, messages, 'auto', 'Scan Explorer DeFi swap');
      if (result.code !== 0) throw new Error(result.rawLog || 'Swap transaction failed.');

      setHistory(prev => [
        {
          hash: result.transactionHash,
          label: `${tradeMode.toUpperCase()} ${swapAmount} ${fromToken.symbol} → ${estimatedOutput} ${toToken.symbol}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: fromToken.chainId });
      setSwapAmount('');
      setRefreshVersion(v => v + 1);
    } catch (error) {
      setTransaction({
        loading: false,
        error: error instanceof Error ? error.message : String(error),
        hash: '',
        chainId: '',
      });
    } finally {
      if (client) await client.disconnect();
    }
  };

  const executeSend = async event => {
    event.preventDefault();
    if (!walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Connect Keplr from the top navigation bar first.');
      if (!recipient.trim().startsWith(`${network.chain.prefix}1`)) {
        throw new Error(`Enter a valid ${network.name} address starting with ${network.chain.prefix}1.`);
      }
      const rawAmount = toBaseUnits(sendAmount, sendDecimals);
      if (BigInt(rawAmount) <= 0n) throw new Error('Enter an amount greater than zero.');
      if (BigInt(rawAmount) > BigInt(balances.byDenom[sendDenom] || '0')) {
        throw new Error(`Insufficient ${sendSymbol} balance.`);
      }

      await window.keplr.enable(network.chainId);
      const signer = window.keplr.getOfflineSigner(network.chainId);
      client = await connectSigningClient(network, signer);
      const result = await client.sendTokens(walletAddress, recipient.trim(), [{ denom: sendDenom, amount: rawAmount }], 'auto', memo);
      if (result.code !== 0) throw new Error(result.rawLog || 'Send transaction failed.');

      setHistory(prev => [
        { hash: result.transactionHash, label: `SEND ${sendAmount} ${sendSymbol}`, time: new Date().toLocaleTimeString() },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setSendAmount('');
      setRefreshVersion(v => v + 1);
    } catch (error) {
      setTransaction({ loading: false, error: error instanceof Error ? error.message : String(error), hash: '', chainId: '' });
    } finally {
      if (client) await client.disconnect();
    }
  };

  const executeDelegate = async event => {
    event.preventDefault();
    if (!walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Connect Keplr from the top navigation bar first.');
      const validator = validators.find(item => item.operator_address === selectedValoper);
      if (!validator) throw new Error('Select an active validator.');
      const rawAmount = toBaseUnits(delegateAmount, network.decimals);
      if (BigInt(rawAmount) <= 0n) throw new Error('Enter an amount greater than zero.');
      if (BigInt(rawAmount) > BigInt(balances.available)) {
        throw new Error(`Insufficient ${network.symbol} balance.`);
      }

      await window.keplr.enable(network.chainId);
      const signer = window.keplr.getOfflineSigner(network.chainId);
      client = await connectSigningClient(network, signer);
      const result = await client.delegateTokens(walletAddress, validator.operator_address, { denom: network.denom, amount: rawAmount }, 'auto', 'Delegate via Scan Explorer');
      if (result.code !== 0) throw new Error(result.rawLog || 'Delegation transaction failed.');

      setHistory(prev => [
        { hash: result.transactionHash, label: `STAKE ${delegateAmount} ${network.symbol}`, time: new Date().toLocaleTimeString() },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setDelegateAmount('');
      setRefreshVersion(v => v + 1);
    } catch (error) {
      setTransaction({ loading: false, error: error instanceof Error ? error.message : String(error), hash: '', chainId: '' });
    } finally {
      if (client) await client.disconnect();
    }
  };

  const executeClaimRewards = async () => {
    if (!walletAddress || !balances.rewardValidators.length) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Connect Keplr from the top navigation bar first.');
      await window.keplr.enable(network.chainId);
      const signer = window.keplr.getOfflineSigner(network.chainId);
      client = await connectSigningClient(network, signer);
      const msgs = balances.rewardValidators.map(validatorAddress => ({
        typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward',
        value: { delegatorAddress: walletAddress, validatorAddress },
      }));
      const result = await client.signAndBroadcast(walletAddress, msgs, 'auto', 'Claim staking rewards');
      if (result.code !== 0) throw new Error(result.rawLog || 'Reward claim failed.');

      setHistory(prev => [
        { hash: result.transactionHash, label: `CLAIM ${formatUnits(balances.rewards, network.decimals)} ${network.symbol}`, time: new Date().toLocaleTimeString() },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setRefreshVersion(v => v + 1);
    } catch (error) {
      setTransaction({ loading: false, error: error instanceof Error ? error.message : String(error), hash: '', chainId: '' });
    } finally {
      if (client) await client.disconnect();
    }
  };

  const sendCoins = balances.coins.filter(coin => BigInt(coin.amount || '0') > 0n);
  const displayedSendCoins = sendCoins.length ? sendCoins : [{ denom: network.denom, amount: '0' }];

  const primaryNav = [
    { id: 'trade', label: 'Trade', icon: TrendingUp },
    { id: 'portfolio', label: 'Portfolio', icon: PieChart },
    { id: 'send', label: 'Send', icon: Send },
    { id: 'stake', label: 'Stake', icon: ShieldCheck },
  ];

  const explorerLinks = [
    { to: `/${network.id}/blocks`, label: 'Blocks', icon: Box },
    { to: `/${network.id}/validators`, label: 'Validators', icon: Users },
    { to: `/${network.id}/ibc`, label: 'IBC Channels', icon: Network },
    { to: `/${network.id}/assets`, label: 'Assets', icon: Coins },
    { to: `/${network.id}/info`, label: 'Chain Info', icon: Info },
  ];

  return (
    <div className="osmo-clean-layout">
      {/* SIDEBAR LATERALE SINISTRA PULITA (STILE OSMOSIS) */}
      <aside className="osmo-clean-sidebar">
        <div className="osmo-clean-brand">
          <TokenBadge symbol={network.symbol} logoUri={network.logo} size={34} />
          <div>
            <strong>{network.name}</strong>
            <span>{network.symbol}</span>
          </div>
        </div>

        <nav className="osmo-clean-nav" aria-label="DeFi navigation">
          {primaryNav.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`osmo-clean-nav-link ${activeTab === item.id ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setTransaction({ loading: false, error: '', hash: '', chainId: '' });
                }}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="osmo-clean-divider" />

        <nav className="osmo-clean-nav secondary" aria-label="Explorer quick links">
          {explorerLinks.map(item => {
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="osmo-clean-nav-link">
                <Icon size={17} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* AREA CENTRALE PULITA SENZA QUADRATINE */}
      <div className="osmo-clean-canvas">
        <div className="osmo-clean-topbar">
          <NetworkDropdown networks={NETWORKS} selected={network} onSelect={updateNetwork} />
        </div>

        <div className="osmo-clean-stage">
          {!walletAddress && (
            <div className="osmo-clean-banner warn">
              <AlertCircle size={15} /> Connect Keplr from the top navbar to sign transactions on {network.name}.
            </div>
          )}
          {walletMessage && !walletAddress && (
            <div className="osmo-clean-banner error"><AlertCircle size={15} /> {walletMessage}</div>
          )}
          {dataError && (
            <div className="osmo-clean-banner error"><AlertCircle size={15} /> {dataError}</div>
          )}

          {/* === 1. TRADE CARD === */}
          {activeTab === 'trade' && (
            <div className="osmo-clean-stack">
              <form className="osmo-clean-card" onSubmit={executeSwap}>
                <div className="osmo-clean-card-top">
                  <div className="osmo-clean-pills">
                    {['buy', 'sell', 'swap'].map(mode => (
                      <button
                        key={mode}
                        type="button"
                        className={tradeMode === mode ? 'is-active' : ''}
                        onClick={() => setTradeMode(mode)}
                      >
                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                {catalogError && <div className="osmo-clean-banner error"><AlertCircle size={15} /> {catalogError}</div>}

                {/* FROM */}
                <div className="osmo-clean-box">
                  <div className="osmo-clean-box-row">
                    <span>From</span>
                    <button type="button" className="osmo-clean-max" onClick={handleUseMaxSource}>
                      Available: {fromToken ? formatUnits(sourceBalance, fromToken.decimals) : '0'} · Max
                    </button>
                  </div>

                  <div className="osmo-clean-box-main">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0"
                      value={swapAmount}
                      onChange={e => setSwapAmount(e.target.value)}
                      disabled={!fromToken}
                      required
                    />
                    <TokenPickerButton
                      token={fromToken}
                      tokens={sourceTokensList}
                      onSelect={setFromToken}
                      label="From token"
                    />
                  </div>
                </div>

                {/* FRECCIA CENTRALE */}
                <div className="osmo-clean-flip-wrap">
                  <button
                    type="button"
                    className="osmo-clean-flip-btn"
                    onClick={handleFlipTokens}
                    disabled={!fromToken || !toToken}
                    aria-label="Swap tokens direction"
                  >
                    <ArrowUpDown size={16} />
                  </button>
                </div>

                {/* TO */}
                <div className="osmo-clean-box">
                  <div className="osmo-clean-box-row">
                    <span>To</span>
                    <span>
                      {reachableLoading
                        ? 'Finding routes…'
                        : `${reachableTokens.length.toLocaleString('en-US')} reachable assets`}
                    </span>
                  </div>

                  <div className="osmo-clean-box-main">
                    <input type="text" readOnly value={estimatedOutput} aria-label="Estimated output" />
                    <TokenPickerButton
                      token={toToken}
                      tokens={reachableTokens}
                      onSelect={setToToken}
                      label="To token"
                    />
                  </div>
                </div>
                {reachableError && (
                  <div className="osmo-clean-banner error"><AlertCircle size={15} /> {reachableError}</div>
                )}

                <div className="osmo-clean-slippage">
                  <label htmlFor="osmo-slip">Slippage tolerance (%)</label>
                  <input
                    id="osmo-slip"
                    type="number"
                    min="0.1"
                    max="50"
                    step="0.1"
                    value={slippage}
                    onChange={e => setSlippage(e.target.value)}
                  />
                </div>

                {quoteLoading && <p className="osmo-muted">Fetching route from Skip Go…</p>}
                {quoteError && <div className="osmo-clean-banner error"><AlertCircle size={15} /> {quoteError}</div>}

                <button
                  type="submit"
                  className="osmo-clean-submit"
                  disabled={transaction.loading || !walletAddress || !swapQuote || catalogLoading}
                >
                  {transaction.loading
                    ? 'Confirming in Keplr…'
                    : !walletAddress
                    ? 'Connect wallet in top bar'
                    : `${tradeMode.charAt(0).toUpperCase() + tradeMode.slice(1)} ${fromToken?.symbol || ''}`}
                </button>
              </form>

              <div className="osmo-clean-history">
                <button type="button" onClick={() => setShowHistory(v => !v)}>
                  <span><Clock size={14} /> Session history ({history.length})</span>
                  <span>{showHistory ? '▾' : '›'}</span>
                </button>
                {showHistory && (
                  <div className="osmo-clean-history-list">
                    {history.length === 0 ? (
                      <p className="osmo-muted">No swaps or transfers in this session.</p>
                    ) : (
                      history.map(item => (
                        <div key={item.hash} className="osmo-clean-history-row">
                          <span>{item.label}</span>
                          <small>{item.time}</small>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* === 2. PORTFOLIO === */}
          {activeTab === 'portfolio' && (
            <div className="osmo-clean-card wide">
              <div className="osmo-clean-card-top">
                <h2>{network.name} Portfolio</h2>
                {dataLoading && <span className="osmo-muted">Updating…</span>}
              </div>
              <div className="osmo-clean-stats">
                <div className="osmo-clean-stat">
                  <span>Available</span>
                  <strong>{formatUnits(balances.available, network.decimals)} {network.symbol}</strong>
                </div>
                <div className="osmo-clean-stat">
                  <span>Staked</span>
                  <strong>{formatUnits(balances.staked, network.decimals)} {network.symbol}</strong>
                </div>
                <div className="osmo-clean-stat">
                  <span>Rewards</span>
                  <strong className="is-green">{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
                </div>
              </div>
            </div>
          )}

          {/* === 3. SEND === */}
          {activeTab === 'send' && (
            <form className="osmo-clean-card" onSubmit={executeSend}>
              <div className="osmo-clean-card-top">
                <h2>Send {sendSymbol}</h2>
                <span className="osmo-muted">Available: {formatUnits(balances.byDenom[sendDenom] || '0', sendDecimals)}</span>
              </div>

              <label className="osmo-clean-field">
                <span>Recipient address</span>
                <input
                  type="text"
                  value={recipient}
                  onChange={e => setRecipient(e.target.value)}
                  placeholder={`${network.chain.prefix}1…`}
                  required
                />
              </label>

              <div className="osmo-clean-two">
                <label className="osmo-clean-field">
                  <span>Amount</span>
                  <input type="number" min="0" step="any" value={sendAmount} onChange={e => setSendAmount(e.target.value)} placeholder="0.1" required />
                </label>
                <label className="osmo-clean-field">
                  <span>Token</span>
                  <select value={sendDenom} onChange={e => setSendDenom(e.target.value)}>
                    {displayedSendCoins.map(coin => {
                      const t = skipTokens.find(item => item.chainId === network.chainId && item.denom === coin.denom);
                      return (
                        <option key={coin.denom} value={coin.denom}>
                          {t?.symbol || coin.denom} · {formatUnits(coin.amount, t?.decimals ?? network.decimals)}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              <label className="osmo-clean-field">
                <span>Memo (optional)</span>
                <input type="text" value={memo} onChange={e => setMemo(e.target.value)} placeholder="Note" />
              </label>

              <button type="submit" className="osmo-clean-submit" disabled={transaction.loading || !walletAddress}>
                {transaction.loading ? 'Sending…' : `Send ${sendSymbol}`}
              </button>
            </form>
          )}

          {/* === 4. STAKE === */}
          {activeTab === 'stake' && (
            <div className="osmo-clean-stack">
              <div className="osmo-clean-reward">
                <div>
                  <span>Pending Staking Rewards</span>
                  <strong>{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
                </div>
                <button
                  type="button"
                  className="osmo-clean-claim"
                  disabled={transaction.loading || !walletAddress || BigInt(balances.rewards) <= 0n}
                  onClick={executeClaimRewards}
                >
                  <Award size={15} /> Claim Rewards
                </button>
              </div>

              <form className="osmo-clean-card" onSubmit={executeDelegate}>
                <div className="osmo-clean-card-top">
                  <h2>Delegate {network.symbol}</h2>
                  <span className="osmo-muted">Available: {formatUnits(balances.available, network.decimals)}</span>
                </div>

                <label className="osmo-clean-field">
                  <span>Validator</span>
                  <select value={selectedValoper} onChange={e => setSelectedValoper(e.target.value)} disabled={!validators.length}>
                    {validators.map(v => (
                      <option key={v.operator_address} value={v.operator_address}>
                        {v.description?.moniker || v.operator_address} · {(Number(v.commission?.commission_rates?.rate || 0) * 100).toFixed(1)}%
                      </option>
                    ))}
                  </select>
                </label>

                <label className="osmo-clean-field">
                  <span>Amount ({network.symbol})</span>
                  <input type="number" min="0" step="any" value={delegateAmount} onChange={e => setDelegateAmount(e.target.value)} placeholder="0.2" required />
                </label>

                <button type="submit" className="osmo-clean-submit" disabled={transaction.loading || !walletAddress || !validators.length}>
                  {transaction.loading ? 'Delegating…' : `Delegate ${network.symbol}`}
                </button>
              </form>
            </div>
          )}

          {transaction.error && (
            <div className="osmo-clean-banner error"><AlertCircle size={15} /> {transaction.error}</div>
          )}
          {transaction.hash && (
            <div className="osmo-clean-banner success">
              <CheckCircle2 size={15} />
              <span>Confirmed: <code>{transaction.hash.slice(0, 14)}…{transaction.hash.slice(-10)}</code></span>
              {transactionNetwork && (
                <Link to={`/${transactionNetwork.id}/tx/${transaction.hash}`}>
                  <ExternalLink size={15} />
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
