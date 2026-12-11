import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GasPrice, SigningStargateClient } from '@cosmjs/stargate';
import {
  AlertCircle,
  ArrowLeftRight,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  PieChart,
  Search,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { chains, fetchWithFallback, withEndpointFallback } from '../lib.js';
import { useKeplr } from '../keplr.jsx';

export const DEFI_SUPPORTED_CHAIN_IDS = ['cosmoshub-4', 'osmosis-1', 'provider'];

const NETWORKS = chains
  .filter(chain => DEFI_SUPPORTED_CHAIN_IDS.includes(chain.chainId))
  .map(chain => ({
    id: chain.id,
    chainId: chain.chainId,
    name: chain.name,
    denom: chain.denom,
    symbol: chain.display,
    decimals: chain.decimals ?? 6,
    gasPrice: `${chain.gasPriceStep?.average ?? 0.025}${chain.denom}`,
    chain,
  }));
const NETWORK_BY_CHAIN_ID = new Map(NETWORKS.map(network => [network.chainId, network]));
const DEFAULT_CHAIN_ID = 'cosmoshub-4';
const EMPTY_BALANCES = {
  available: '0',
  staked: '0',
  rewards: '0',
  rewardValidators: [],
  byDenom: {},
  coins: [],
};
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
  return JSON.stringify([token.chainId, token.denom]);
}

function withSelectedToken(tokens, selected) {
  if (!selected || tokens.some(token => tokenKey(token) === tokenKey(selected))) return tokens;
  return [selected, ...tokens];
}

async function responseJson(response, label) {
  if (!response.ok) throw new Error(`${label} failed (HTTP ${response.status}).`);
  return response.json();
}

async function connectSigningClient(network, signer) {
  return withEndpointFallback(network.chain, 'rpc', endpoint =>
    SigningStargateClient.connectWithSigner(endpoint, signer, {
      gasPrice: GasPrice.fromString(network.gasPrice),
    }),
  );
}

export default function CosmosDeFiHub({ initialChainId = DEFAULT_CHAIN_ID }) {
  const navigate = useNavigate();
  const { acct, connect, busy: walletBusy, msg: walletMessage } = useKeplr();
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
  const [transaction, setTransaction] = useState({ loading: false, error: '', hash: '', chainId: '' });
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  const [skipTokens, setSkipTokens] = useState([]);
  const [tokenSearch, setTokenSearch] = useState('');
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
    setFromToken(null);
    setToToken(null);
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
        setFromToken(defaultFrom || null);
        setToToken(defaultTo || null);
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

  const filteredTokens = useMemo(() => {
    const query = tokenSearch.trim().toLowerCase();
    const matching = !query
      ? skipTokens
      : skipTokens.filter(token =>
        `${token.symbol} ${token.name} ${token.chainName}`.toLowerCase().includes(query)
      );
    return matching.slice(0, 80);
  }, [skipTokens, tokenSearch]);

  const fromOptions = useMemo(
    () => withSelectedToken(filteredTokens.filter(token => token.chainId === network.chainId), fromToken),
    [filteredTokens, fromToken, network.chainId],
  );
  const toOptions = useMemo(
    () => withSelectedToken(filteredTokens, toToken),
    [filteredTokens, toToken],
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

  const executeSwap = async event => {
    event.preventDefault();
    if (!swapQuote || !fromToken || !toToken || !walletAddress) return;
    setTransaction({ loading: true, error: '', hash: '', chainId: '' });
    let client;

    try {
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr and try again.');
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

      const messages = cosmosTx.msgs.map(message => {
        if (!message.msg_type_url || !message.msg) throw new Error('Skip Go returned an invalid swap message.');
        return {
          typeUrl: message.msg_type_url,
          value: typeof message.msg === 'string' ? JSON.parse(message.msg) : message.msg,
        };
      });
      client = await connectSigningClient(sourceNetwork, sourceSigner);
      const result = await client.signAndBroadcast(
        sourceAccount.address,
        messages,
        'auto',
        'Cosmos DeFi Hub swap',
      );
      if (result.code !== 0) throw new Error(result.rawLog || 'Swap transaction failed.');

      setHistory(prev => [
        {
          hash: result.transactionHash,
          label: `SWAP ${swapAmount} ${fromToken.symbol} → ${estimatedOutput} ${toToken.symbol}`,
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
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr and try again.');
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
          label: `SEND ${sendAmount} ${sendSymbol} → ${recipient.trim().slice(0, 10)}…`,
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
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr and try again.');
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
      if (!window.keplr) throw new Error('Keplr is not available. Connect Keplr and try again.');
      await window.keplr.enable(network.chainId);
      const signer = window.keplr.getOfflineSigner(network.chainId);
      client = await connectSigningClient(network, signer);
      const messages = balances.rewardValidators.map(validatorAddress => ({
        typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward',
        value: { delegatorAddress: walletAddress, validatorAddress },
      }));
      const result = await client.signAndBroadcast(walletAddress, messages, 'auto', 'Claim staking rewards');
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

  const setToken = (value, setter) => {
    try {
      const [chainId, denom] = JSON.parse(value);
      setter(skipTokens.find(token => token.chainId === chainId && token.denom === denom) || null);
    } catch {
      setter(null);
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
    <div className="osmo-shell">
      <aside className="osmo-sidebar">
        <div className="osmo-sidebar-top">
          <div className="osmo-brand">
            <span className="osmo-brand-orb" aria-hidden="true" />
            <span>COSMOS BANK</span>
          </div>
          <nav className="osmo-nav" aria-label="DeFi tools">
            {sidebarNav.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`osmo-nav-item ${activeTab === item.id ? 'is-active' : ''}`}
                  aria-current={activeTab === item.id ? 'page' : undefined}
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
        </div>
        <div className="osmo-network-box">
          <label htmlFor="osmo-network-select">Network</label>
          <select
            id="osmo-network-select"
            value={selectedChainId}
            onChange={event => updateNetwork(event.target.value)}
          >
            {NETWORKS.map(item => (
              <option key={item.chainId} value={item.chainId}>{item.name}</option>
            ))}
          </select>
        </div>
      </aside>

      <div className="osmo-stage">
        <header className="osmo-topbar">
          {walletAddress ? (
            <div className="osmo-wallet-pill">
              <div className="osmo-wallet-avatar" aria-hidden="true">K</div>
              <div>
                <strong title={walletAddress}>{walletAddress.slice(0, 8)}…{walletAddress.slice(-5)}</strong>
                <span>{formatUnits(balances.available, network.decimals)} {network.symbol}</span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="osmo-connect-btn"
              disabled={walletBusy}
              onClick={() => connect(network.chain, 'keplr')}
            >
              <Wallet size={15} /> {walletBusy ? 'Connecting…' : 'Connect Keplr'}
            </button>
          )}
        </header>

        <div className="osmo-center">
          {!isSupportedRoute && (
            <div className="osmo-alert error" role="alert">
              <AlertCircle size={16} /> Choose Cosmos Hub, Osmosis, or Cosmos Provider Testnet from the sidebar.
            </div>
          )}
          {walletMessage && !walletAddress && (
            <div className="osmo-alert error" role="alert"><AlertCircle size={16} /> {walletMessage}</div>
          )}
          {dataError && (
            <div className="osmo-alert error" role="alert"><AlertCircle size={16} /> {dataError}</div>
          )}

          {activeTab === 'trade' && (
            <div className="osmo-card-stack">
              <form className="osmo-card" onSubmit={executeSwap}>
                <div className="osmo-card-header">
                  <h2>Swap tokens</h2>
                  <span className="osmo-badge">Market</span>
                </div>
                <div className="osmo-subrow">
                  <span>Enter an amount to swap</span>
                  <button type="button" className="osmo-add-funds" onClick={handleUseMaxSource}>
                    Max ({fromToken ? formatUnits(sourceBalance, fromToken.decimals, 2) : '0'})
                  </button>
                </div>
                <label className="osmo-search-bar">
                  <Search size={14} />
                  <input
                    type="search"
                    placeholder={catalogLoading ? 'Loading tokens…' : `Search ${skipTokens.length.toLocaleString('en-US')} Cosmos tokens`}
                    value={tokenSearch}
                    onChange={event => setTokenSearch(event.target.value)}
                    aria-label="Search tokens"
                  />
                </label>
                {catalogError && <div className="osmo-alert error" role="alert"><AlertCircle size={15} /> {catalogError}</div>}

                <div className="osmo-asset-box">
                  <div className="osmo-asset-caption">
                    <label htmlFor="defi-swap-amount">You pay</label>
                    <span>Balance: {fromToken ? formatUnits(sourceBalance, fromToken.decimals, 4) : '0'}</span>
                  </div>
                  <div className="osmo-hero-input">
                    <input
                      id="defi-swap-amount"
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0"
                      value={swapAmount}
                      onChange={event => setSwapAmount(event.target.value)}
                      disabled={!fromToken}
                      required
                    />
                    <select
                      className="osmo-token-pill"
                      value={fromToken ? tokenKey(fromToken) : ''}
                      onChange={event => setToken(event.target.value, setFromToken)}
                      aria-label="Source token"
                    >
                      {fromOptions.map(token => (
                        <option key={tokenKey(token)} value={tokenKey(token)}>
                          {token.symbol} ({token.chainName})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="osmo-swap-divider"><ArrowLeftRight size={16} aria-hidden="true" /></div>

                <div className="osmo-asset-box">
                  <div className="osmo-asset-caption">
                    <span>You receive</span>
                    <span>Estimated output</span>
                  </div>
                  <div className="osmo-hero-input">
                    <input type="text" readOnly value={estimatedOutput} aria-label="Estimated output" />
                    <select
                      className="osmo-token-pill"
                      value={toToken ? tokenKey(toToken) : ''}
                      onChange={event => setToken(event.target.value, setToToken)}
                      aria-label="Destination token"
                    >
                      {toOptions.map(token => (
                        <option key={tokenKey(token)} value={tokenKey(token)}>
                          {token.symbol} ({token.chainName})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="osmo-slippage-inline">
                  <label htmlFor="osmo-slippage">Slippage tolerance</label>
                  <input
                    id="osmo-slippage"
                    type="number"
                    min="0.1"
                    max="50"
                    step="0.1"
                    value={slippage}
                    onChange={event => setSlippage(event.target.value)}
                  />
                  <span>%</span>
                </div>
                {quoteLoading && <p className="osmo-hint">Fetching best route via Skip Go…</p>}
                {quoteError && <div className="osmo-alert error" role="status"><AlertCircle size={15} /> {quoteError}</div>}
                {swapQuote && toToken && (
                  <p className="osmo-rate-line">
                    Expected output: {estimatedOutput} {toToken.symbol}. Review and approve the transaction in Keplr.
                  </p>
                )}
                <button
                  type="submit"
                  className="osmo-primary-cta"
                  disabled={transaction.loading || !walletAddress || !swapQuote || catalogLoading}
                >
                  {transaction.loading ? 'Confirming in Keplr…' : !walletAddress ? 'Connect Keplr to Swap' : 'Review swap'}
                </button>
              </form>

              <div className="osmo-history-box">
                <button
                  type="button"
                  className="osmo-history-toggle"
                  aria-expanded={showHistory}
                  onClick={() => setShowHistory(open => !open)}
                >
                  <span><Clock size={14} /> Recent activity ({history.length})</span>
                  <span>{showHistory ? '▾' : '›'}</span>
                </button>
                {showHistory && (
                  <div className="osmo-history-list">
                    {history.length === 0 ? (
                      <p className="osmo-hint">No recent transactions in this session.</p>
                    ) : (
                      history.map(item => (
                        <div key={item.hash} className="osmo-history-row">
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

          {activeTab === 'send' && (
            <form className="osmo-card" onSubmit={executeSend}>
              <div className="osmo-card-header">
                <h2>Send assets</h2>
                <span className="osmo-badge">{network.name}</span>
              </div>
              <label className="osmo-field">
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
              <div className="osmo-split-fields">
                <label className="osmo-field">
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
                <label className="osmo-field">
                  <span>Token</span>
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
              <label className="osmo-field">
                <span>Memo (optional)</span>
                <input type="text" value={memo} onChange={event => setMemo(event.target.value)} placeholder="Payment note" />
              </label>
              <button type="submit" className="osmo-primary-cta" disabled={transaction.loading || !walletAddress}>
                {transaction.loading ? 'Sending…' : `Send ${sendSymbol}`}
              </button>
            </form>
          )}

          {activeTab === 'stake' && (
            <div className="osmo-card-stack">
              <div className="osmo-reward-banner">
                <div>
                  <span>Accrued staking rewards</span>
                  <strong>{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
                </div>
                <button
                  type="button"
                  className="osmo-claim-btn"
                  disabled={transaction.loading || !walletAddress || BigInt(balances.rewards) <= 0n}
                  onClick={executeClaimRewards}
                >
                  <Award size={15} /> Claim rewards
                </button>
              </div>
              <form className="osmo-card" onSubmit={executeDelegate}>
                <div className="osmo-card-header">
                  <h2>Stake {network.symbol}</h2>
                  <span className="osmo-badge">Available: {formatUnits(balances.available, network.decimals)}</span>
                </div>
                <label className="osmo-field">
                  <span>Validator</span>
                  <select
                    value={selectedValoper}
                    onChange={event => setSelectedValoper(event.target.value)}
                    required
                    disabled={!validators.length}
                  >
                    {validators.map(validator => (
                      <option key={validator.operator_address} value={validator.operator_address}>
                        {validator.description?.moniker || validator.operator_address}
                        {' · '}{(Number(validator.commission?.commission_rates?.rate || 0) * 100).toFixed(1)}% commission
                      </option>
                    ))}
                  </select>
                </label>
                <label className="osmo-field">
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
                <button type="submit" className="osmo-primary-cta" disabled={transaction.loading || !walletAddress || !validators.length}>
                  {transaction.loading ? 'Delegating…' : `Stake ${network.symbol}`}
                </button>
              </form>
            </div>
          )}

          {activeTab === 'portfolio' && (
            <div className="osmo-card wide">
              <div className="osmo-card-header">
                <h2>Portfolio overview</h2>
                <span className="osmo-badge">{dataLoading ? 'Syncing…' : network.name}</span>
              </div>
              <div className="osmo-portfolio-grid">
                <div className="osmo-stat-tile">
                  <span>Available balance</span>
                  <strong>{formatUnits(balances.available, network.decimals)} {network.symbol}</strong>
                </div>
                <div className="osmo-stat-tile">
                  <span>Staked principal</span>
                  <strong>{formatUnits(balances.staked, network.decimals)} {network.symbol}</strong>
                </div>
                <div className="osmo-stat-tile">
                  <span>Unclaimed rewards</span>
                  <strong className="accent">{formatUnits(balances.rewards, network.decimals)} {network.symbol}</strong>
                </div>
              </div>
            </div>
          )}

          {transaction.error && (
            <div className="osmo-alert error" role="alert"><AlertCircle size={16} /> {transaction.error}</div>
          )}
          {transaction.hash && (
            <div className="osmo-alert success" role="status">
              <CheckCircle2 size={16} />
              <span>Confirmed: <code>{transaction.hash.slice(0, 14)}…{transaction.hash.slice(-10)}</code></span>
              {transactionNetwork && (
                <Link to={`/${transactionNetwork.id}/tx/${transaction.hash}`} aria-label="View transaction">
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
