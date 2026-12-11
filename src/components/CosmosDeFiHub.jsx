import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GasPrice } from '@cosmjs/stargate';
import {
  AlertCircle,
  ArrowLeftRight,
  Award,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  PieChart,
  Search,
  Send,
  ShieldCheck,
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
const DEFAULT_CHAIN_ID = 'cosmoshub-4';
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

async function connectSigningClient(network, signer) {
  const { SigningCosmWasmClient } = await import('@cosmjs/cosmwasm-stargate');
  return withEndpointFallback(network.chain, 'rpc', endpoint =>
    SigningCosmWasmClient.connectWithSigner(endpoint, signer, {
      gasPrice: GasPrice.fromString(network.gasPrice),
    }),
  );
}

function normalizeSkipMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) {
    throw new Error('Skip Go returned an invalid message list.');
  }

  const encoder = new TextEncoder();
  return rawMessages.map(message => {
    if (!message?.msg_type_url || message.msg === undefined || message.msg === null) {
      throw new Error('Skip Go returned an invalid swap message.');
    }

    const parsedValue = typeof message.msg === 'string' ? JSON.parse(message.msg) : message.msg;
    if (!parsedValue || typeof parsedValue !== 'object' || Array.isArray(parsedValue)) {
      throw new Error('Skip Go returned an invalid swap message value.');
    }
    const value = { ...parsedValue };

    if (message.msg_type_url === '/cosmwasm.wasm.v1.MsgExecuteContract') {
      if (value.msg === undefined) {
        throw new Error('Skip Go returned a CosmWasm message without a contract payload.');
      }
      if (!(value.msg instanceof Uint8Array)) {
        const json = typeof value.msg === 'string' ? value.msg : JSON.stringify(value.msg);
        value.msg = encoder.encode(json);
      }
    }

    return {
      typeUrl: message.msg_type_url,
      value,
    };
  });
}

/* Use token initials when the remote logo cannot load. */
function TokenBadge({ symbol, logoUri, size = 24 }) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [logoUri]);

  if (logoUri && !broken) {
    return (
      <img
        src={logoUri}
        alt={symbol}
        width={size}
        height={size}
        className="scan-token-img"
        style={{ width: size, height: size }}
        onError={() => setBroken(true)}
      />
    );
  }

  return (
    <span
      className="scan-token-fallback"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.floor(size * 0.44)) }}
      aria-hidden="true"
    >
      {(symbol || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}

/* Network dropdown with a chain logo and a yellow Testnet badge. */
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
    <div className="scan-net-dropdown" ref={ref}>
      <button
        type="button"
        className="scan-net-trigger"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
      >
        <TokenBadge symbol={selected.symbol} logoUri={selected.logo} size={22} />
        <span className="scan-net-name">{selected.name}</span>
        {selected.type === 'testnet' && <span className="scan-testnet-badge">Testnet</span>}
        <ChevronDown size={15} />
      </button>

      {open && (
        <div className="scan-net-menu" role="listbox">
          {networks.map(item => (
            <button
              key={item.chainId}
              type="button"
              className={`scan-net-option ${item.chainId === selected.chainId ? 'is-selected' : ''}`}
              onClick={() => {
                onSelect(item.chainId);
                setOpen(false);
              }}
            >
              <TokenBadge symbol={item.symbol} logoUri={item.logo} size={22} />
              <span className="scan-net-option-label">{item.name}</span>
              {item.type === 'testnet' && <span className="scan-testnet-badge">Testnet</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* Token picker with logos and an integrated search field. */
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
        className="scan-token-trigger"
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
        aria-label={label}
      >
        {token ? (
          <>
            <TokenBadge symbol={token.symbol} logoUri={token.logoUri} size={24} />
            <span className="scan-token-trigger-text">
              <strong>{token.symbol}</strong>
              <small>{token.chainName}</small>
            </span>
          </>
        ) : (
          <span>Select token</span>
        )}
        <ChevronDown size={15} />
      </button>

      {open && (
        <div className="scan-picker-backdrop" onClick={() => setOpen(false)}>
          <div className="scan-picker-dialog" onClick={event => event.stopPropagation()}>
            <div className="scan-picker-head">
              <h3>{label}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close">
                <X size={17} />
              </button>
            </div>

            <div className="scan-picker-search">
              <Search size={15} />
              <input
                type="search"
                autoFocus
                placeholder="Search by symbol, name, or network…"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
            </div>

            <div className="scan-picker-list">
              {filtered.length === 0 ? (
                <p className="scan-picker-empty">No matching tokens found.</p>
              ) : (
                filtered.map(item => {
                  const active = token && tokenKey(token) === tokenKey(item);
                  return (
                    <button
                      key={tokenKey(item)}
                      type="button"
                      className={`scan-picker-row ${active ? 'is-selected' : ''}`}
                      onClick={() => {
                        onSelect(item);
                        setOpen(false);
                      }}
                    >
                      <TokenBadge symbol={item.symbol} logoUri={item.logoUri} size={28} />
                      <div className="scan-picker-meta">
                        <strong>{item.symbol}</strong>
                        <span>{item.name} · {item.chainName}</span>
                      </div>
                    </button>
                  );
                })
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
  const isSupportedRoute = NETWORK_BY_CHAIN_ID.has(initialChainId);
  const walletAddress = acct?.provider === 'keplr' && acct.id === network.id ? acct.address : '';

  const [balances, setBalances] = useState(EMPTY_BALANCES);
  const [validators, setValidators] = useState([]);
  const [selectedValoper, setSelectedValoper] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [activeTab, setActiveTab] = useState('trade');
  const [tradeMode, setTradeMode] = useState('swap');
  const [orderType, setOrderType] = useState('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [transaction, setTransaction] = useState({ loading: false, error: '', hash: '', chainId: '' });
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  const [skipTokens, setSkipTokens] = useState([]);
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
    const nextChainId = NETWORK_BY_CHAIN_ID.has(initialChainId) ? initialChainId : DEFAULT_CHAIN_ID;
    setSelectedChainId(nextChainId);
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
          nextValidators.some(validator => validator.operator_address === current)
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
    setSwapQuote(null);

    async function loadCatalog() {
      try {
        const testnetParam = network.chainId === 'provider' ? '&only_testnets=true' : '';
        const assetParam = network.chainId === 'provider' ? '?only_testnets=true' : '';
        const [chainsResponse, assetsResponse] = await Promise.all([
          fetch(`${SKIP_API}/v2/info/chains?include_evm=false&include_svm=false${testnetParam}`, {
            signal: controller.signal,
          }),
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
        const defaultTo =
          tokens.find(token => token.chainId === 'osmosis-1' && token.symbol === 'OSMO')
          || tokens.find(token => token.chainId !== defaultFrom?.chainId || token.denom !== defaultFrom?.denom);

        setSkipTokens(tokens);
        setFromToken(current =>
          sourceTokens.find(token => current && tokenKey(token) === tokenKey(current)) || defaultFrom || null
        );
        setToToken(current =>
          tokens.find(token => current && tokenKey(token) === tokenKey(current)) || defaultTo || null
        );
        if (!defaultFrom) {
          setCatalogError(`Skip Go has no source assets listed for ${network.name}.`);
        }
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

  const handleUseMaxSource = () => {
    if (!fromToken) return;
    const raw = BigInt(sourceBalance || '0');
    const feeReserve = fromToken.denom === network.denom ? 15000n : 0n;
    const usable = raw > feeReserve ? raw - feeReserve : 0n;
    setSwapAmount(formatUnits(usable.toString(), fromToken.decimals, fromToken.decimals).replace(/,/g, ''));
  };

  const handleFlipTokens = () => {
    if (!fromToken || !toToken) return;
    const targetNetwork = NETWORK_BY_CHAIN_ID.get(toToken.chainId);
    if (!targetNetwork) return;

    if (targetNetwork.chainId !== network.chainId) {
      setSelectedChainId(targetNetwork.chainId);
      navigate(`/${targetNetwork.id}/defi`);
    }

    const previousFrom = fromToken;
    setFromToken(toToken);
    setToToken(previousFrom);
    setSwapAmount('');
    setSwapQuote(null);
  };

  const executeSwap = async event => {
    event.preventDefault();
    if (!swapQuote || !fromToken || !toToken || !walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr from the top bar.');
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
      const destinationSigner = fromToken.chainId === toToken.chainId
        ? sourceSigner
        : window.keplr.getOfflineSigner(toToken.chainId);
      const [sourceAccount] = await sourceSigner.getAccounts();
      const [destinationAccount] = fromToken.chainId === toToken.chainId
        ? [sourceAccount]
        : await destinationSigner.getAccounts();
      if (!sourceAccount?.address || !destinationAccount?.address) {
        throw new Error('Keplr did not return an account for the selected route.');
      }

      const accountByChain = new Map([
        [fromToken.chainId, sourceAccount.address],
        [toToken.chainId, destinationAccount.address],
      ]);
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
      const result = await client.signAndBroadcast(
        sourceAccount.address,
        messages,
        'auto',
        'Scan Explorer DeFi swap',
      );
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
      setRefreshVersion(version => version + 1);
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
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr from the top bar.');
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
      const result = await client.sendTokens(
        walletAddress,
        recipient.trim(),
        [{ denom: sendDenom, amount: rawAmount }],
        'auto',
        memo,
      );
      if (result.code !== 0) throw new Error(result.rawLog || 'Send transaction failed.');

      setHistory(prev => [
        {
          hash: result.transactionHash,
          label: `SEND ${sendAmount} ${sendSymbol} → ${recipient.slice(0, 10)}…`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setSendAmount('');
      setRefreshVersion(version => version + 1);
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

  const executeDelegate = async event => {
    event.preventDefault();
    if (!walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr from the top bar.');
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
      const result = await client.delegateTokens(
        walletAddress,
        validator.operator_address,
        { denom: network.denom, amount: rawAmount },
        'auto',
        'Delegate via Scan Explorer',
      );
      if (result.code !== 0) throw new Error(result.rawLog || 'Delegation transaction failed.');

      setHistory(prev => [
        {
          hash: result.transactionHash,
          label: `STAKE ${delegateAmount} ${network.symbol} → ${validator.description?.moniker || 'Validator'}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setDelegateAmount('');
      setRefreshVersion(version => version + 1);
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

  const executeClaimRewards = async () => {
    if (!walletAddress || !balances.rewardValidators.length) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr from the top bar.');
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
        {
          hash: result.transactionHash,
          label: `CLAIM ${formatUnits(balances.rewards, network.decimals)} ${network.symbol}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
      setTransaction({ loading: false, error: '', hash: result.transactionHash, chainId: network.chainId });
      setRefreshVersion(version => version + 1);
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

  const sendCoins = balances.coins.filter(coin => BigInt(coin.amount || '0') > 0n);
  const displayedSendCoins = sendCoins.length
    ? sendCoins
    : [{ denom: network.denom, amount: '0' }];

  const sidebarNav = [
    { id: 'trade', label: 'Trade', icon: ArrowLeftRight },
    { id: 'send', label: 'Send', icon: Send },
    { id: 'stake', label: 'Stake', icon: ShieldCheck },
    { id: 'portfolio', label: 'Portfolio', icon: PieChart },
  ];

  return (
    <div className="scan-defi-page">
      {/* Sidebar with the selected chain logo */}
      <aside className="scan-defi-sidebar">
        <div className="scan-defi-chain-identity">
          <TokenBadge symbol={network.symbol} logoUri={network.logo} size={32} />
          <div>
            <strong>{network.name}</strong>
            <span>{network.symbol} · Banking</span>
          </div>
        </div>

        <nav className="scan-defi-nav" aria-label="Banking tools">
          {sidebarNav.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`scan-defi-nav-item ${activeTab === item.id ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setTransaction({ loading: false, error: '', hash: '', chainId: '' });
                }}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main content area */}
      <main className="scan-defi-main">
        {/* Header with network selector and yellow Testnet badge */}
        <header className="scan-defi-header">
          <div>
            <h1>{network.name} Banking &amp; Swap</h1>
            <p>Swap, send, and stake using the wallet connected in the top bar.</p>
          </div>

          <NetworkDropdown
            networks={NETWORKS}
            selected={network}
            onSelect={updateNetwork}
          />
        </header>

        {!isSupportedRoute && (
          <div className="scan-defi-alert error" role="alert">
            <AlertCircle size={16} /> The DeFi Hub is not available for this chain. Choose another network above.
          </div>
        )}
        {!walletAddress && (
          <div className="scan-defi-alert warn" role="status">
            <AlertCircle size={16} /> Wallet not connected on {network.name}. Connect Keplr from the top navigation bar.
          </div>
        )}
        {walletMessage && !walletAddress && (
          <div className="scan-defi-alert error" role="alert"><AlertCircle size={16} /> {walletMessage}</div>
        )}
        {dataError && (
          <div className="scan-defi-alert error" role="alert"><AlertCircle size={16} /> {dataError}</div>
        )}

        {/* === 1. TRADE === */}
        {activeTab === 'trade' && (
          <div className="scan-defi-workspace">
            <form className="scan-defi-surface" onSubmit={executeSwap}>
              <div className="scan-defi-toolbar">
                <div className="scan-seg-group">
                  {['swap', 'buy', 'sell'].map(mode => (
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

                <div className="scan-seg-group subtle">
                  {['market', 'limit'].map(mode => (
                    <button
                      key={mode}
                      type="button"
                      className={orderType === mode ? 'is-active' : ''}
                      onClick={() => setOrderType(mode)}
                    >
                      {mode.charAt(0).toUpperCase() + mode.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {catalogError && <div className="scan-defi-alert error"><AlertCircle size={15} /> {catalogError}</div>}

              {/* BOX FROM */}
              <div className="scan-asset-panel">
                <div className="scan-asset-top">
                  <span>You pay</span>
                  <div className="scan-balance-actions">
                    <span>Available: {fromToken ? formatUnits(sourceBalance, fromToken.decimals) : '0'} {fromToken?.symbol || ''}</span>
                    <button type="button" className="scan-max-pill" onClick={handleUseMaxSource}>
                      Max
                    </button>
                  </div>
                </div>

                <div className="scan-asset-row">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.0"
                    value={swapAmount}
                    onChange={event => setSwapAmount(event.target.value)}
                    disabled={!fromToken}
                    required
                  />
                  <TokenPickerButton
                    token={fromToken}
                    tokens={sourceTokensList}
                    onSelect={setFromToken}
                    label="Select source token"
                  />
                </div>
              </div>

              <div className="scan-swap-separator">
                <button
                  type="button"
                  className="scan-swap-icon"
                  onClick={handleFlipTokens}
                  disabled={!fromToken || !toToken || !NETWORK_BY_CHAIN_ID.has(toToken.chainId)}
                  title={
                    toToken && !NETWORK_BY_CHAIN_ID.has(toToken.chainId)
                      ? `Switch to ${toToken.chainName} to swap from it`
                      : 'Reverse token order'
                  }
                  aria-label="Reverse token order"
                >
                  <ArrowLeftRight size={15} />
                </button>
              </div>

              {/* BOX TO */}
              <div className="scan-asset-panel">
                <div className="scan-asset-top">
                  <span>You receive (estimated)</span>
                  <span>{catalogLoading ? 'Loading catalog…' : `${skipTokens.length.toLocaleString('en-US')} tokens`}</span>
                </div>

                <div className="scan-asset-row">
                  <input type="text" readOnly value={estimatedOutput} aria-label="Estimated output" />
                  <TokenPickerButton
                    token={toToken}
                    tokens={skipTokens}
                    onSelect={setToToken}
                    label="Select destination token"
                  />
                </div>
              </div>

              {orderType === 'limit' && (
                <div className="scan-inline-setting">
                  <span>Target price</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={limitPrice}
                    onChange={event => setLimitPrice(event.target.value)}
                  />
                </div>
              )}

              <div className="scan-inline-setting">
                <label htmlFor="scan-slippage">Slippage tolerance (%)</label>
                <input
                  id="scan-slippage"
                  type="number"
                  min="0.1"
                  max="50"
                  step="0.1"
                  value={slippage}
                  onChange={event => setSlippage(event.target.value)}
                />
              </div>

              {quoteLoading && <p className="scan-muted-line">Finding best route via Skip Go…</p>}
              {quoteError && <div className="scan-defi-alert error"><AlertCircle size={15} /> {quoteError}</div>}

              <button
                type="submit"
                className="scan-primary-btn"
                disabled={transaction.loading || !walletAddress || !swapQuote || catalogLoading}
              >
                {transaction.loading
                  ? 'Confirming in wallet…'
                  : !walletAddress
                  ? 'Connect wallet in top bar'
                  : `${tradeMode.charAt(0).toUpperCase() + tradeMode.slice(1)} ${fromToken?.symbol || ''}`}
              </button>
            </form>

            {/* Cronologia sessione */}
            <div className="scan-history-panel">
              <button
                type="button"
                className="scan-history-header"
                onClick={() => setShowHistory(open => !open)}
              >
                <span><Clock size={14} /> Session history ({history.length})</span>
                <span>{showHistory ? '▾' : '›'}</span>
              </button>
              {showHistory && (
                <div className="scan-history-body">
                  {history.length === 0 ? (
                    <p className="scan-muted-line">No transactions submitted yet in this session.</p>
                  ) : (
                    history.map(item => (
                      <div key={item.hash} className="scan-history-item">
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

        {/* === 2. SEND === */}
        {activeTab === 'send' && (
          <div className="scan-defi-workspace">
            <form className="scan-defi-surface" onSubmit={executeSend}>
              <div className="scan-defi-toolbar">
                <h2>Send {sendSymbol}</h2>
                <span className="scan-chip">Available: {formatUnits(balances.byDenom[sendDenom] || '0', sendDecimals)}</span>
              </div>

              <label className="scan-field">
                <span>Recipient address</span>
                <input
                  type="text"
                  value={recipient}
                  onChange={event => setRecipient(event.target.value)}
                  placeholder={`${network.chain.prefix}1…`}
                  autoComplete="off"
                  spellCheck="false"
                  required
                />
              </label>

              <div className="scan-two-cols">
                <label className="scan-field">
                  <span>Amount</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={sendAmount}
                    onChange={event => setSendAmount(event.target.value)}
                    placeholder="0.1"
                    required
                  />
                </label>
                <label className="scan-field">
                  <span>Asset</span>
                  <select value={sendDenom} onChange={event => setSendDenom(event.target.value)}>
                    {displayedSendCoins.map(coin => {
                      const token = skipTokens.find(item => item.chainId === network.chainId && item.denom === coin.denom);
                      return (
                        <option key={coin.denom} value={coin.denom}>
                          {token?.symbol || coin.denom} · {formatUnits(coin.amount, token?.decimals ?? network.decimals)}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              <label className="scan-field">
                <span>Memo (optional)</span>
                <input type="text" value={memo} onChange={event => setMemo(event.target.value)} placeholder="Transfer note" />
              </label>

              <button type="submit" className="scan-primary-btn" disabled={transaction.loading || !walletAddress}>
                {transaction.loading ? 'Sending…' : `Send ${sendSymbol}`}
              </button>
            </form>
          </div>
        )}

        {/* === 3. STAKE & REWARDS === */}
        {activeTab === 'stake' && (
          <div className="scan-defi-workspace">
            <div className="scan-reward-strip">
              <div>
                <span>Unclaimed Staking Rewards</span>
                <strong>{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
              </div>
              <button
                type="button"
                className="scan-claim-btn"
                disabled={transaction.loading || !walletAddress || BigInt(balances.rewards) <= 0n}
                onClick={executeClaimRewards}
              >
                <Award size={15} /> Claim Rewards
              </button>
            </div>

            <form className="scan-defi-surface" onSubmit={executeDelegate}>
              <div className="scan-defi-toolbar">
                <h2>Delegate {network.symbol}</h2>
                <span className="scan-chip">Available: {formatUnits(balances.available, network.decimals)}</span>
              </div>

              <label className="scan-field">
                <span>Active validator</span>
                <select
                  value={selectedValoper}
                  onChange={event => setSelectedValoper(event.target.value)}
                  required
                  disabled={!validators.length}
                >
                  {validators.map(validator => (
                    <option key={validator.operator_address} value={validator.operator_address}>
                      {validator.description?.moniker || validator.operator_address}
                      {' · '}{(Number(validator.commission?.commission_rates?.rate || 0) * 100).toFixed(1)}%
                    </option>
                  ))}
                </select>
              </label>

              <label className="scan-field">
                <span>Amount ({network.symbol})</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={delegateAmount}
                  onChange={event => setDelegateAmount(event.target.value)}
                  placeholder="0.2"
                  required
                />
              </label>

              <button type="submit" className="scan-primary-btn" disabled={transaction.loading || !walletAddress || !validators.length}>
                {transaction.loading ? 'Delegating…' : `Delegate ${network.symbol}`}
              </button>
            </form>
          </div>
        )}

        {/* === 4. PORTFOLIO === */}
        {activeTab === 'portfolio' && (
          <div className="scan-defi-workspace wide">
            <div className="scan-portfolio-cards">
              <div className="scan-stat-box">
                <span>Available Balance</span>
                <strong>{formatUnits(balances.available, network.decimals)} {network.symbol}</strong>
                {dataLoading && <small>Refreshing…</small>}
              </div>
              <div className="scan-stat-box">
                <span>Staked Principal</span>
                <strong>{formatUnits(balances.staked, network.decimals)} {network.symbol}</strong>
              </div>
              <div className="scan-stat-box">
                <span>Pending Rewards</span>
                <strong className="accent">{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
              </div>
            </div>
          </div>
        )}

        {/* Transaction result */}
        {transaction.error && (
          <div className="scan-defi-alert error" role="alert"><AlertCircle size={16} /> {transaction.error}</div>
        )}
        {transaction.hash && (
          <div className="scan-defi-alert success" role="status">
            <CheckCircle2 size={16} />
            <span>Confirmed: <code>{transaction.hash.slice(0, 14)}…{transaction.hash.slice(-10)}</code></span>
            {transactionNetwork && (
              <Link to={`/${transactionNetwork.id}/tx/${transaction.hash}`} aria-label="View transaction">
                <ExternalLink size={15} />
              </Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}