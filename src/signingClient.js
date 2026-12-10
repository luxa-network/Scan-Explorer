import { GasPrice, SigningStargateClient } from '@cosmjs/stargate';
import { C, fetchWithFallback, getPreferredEndpoint, withEndpointFallback } from './lib.js';
import { getActiveLedgerConnection } from './ledger.js';

export const WALLET_PROVIDER_KEY = 'explorer:wallet-provider';

export function isSpiderWallet(api) {
  return Boolean(api && (api.isSpiderVault || api.__SPIDER_ACTIVE__ || api.isLuxa));
}

function spiderApi() {
  if (isSpiderWallet(window.luxa)) return window.luxa;
  if (isSpiderWallet(window.keplr)) return window.keplr;
  return null;
}

function keplrApi() {
  if (window.keplr && !isSpiderWallet(window.keplr)) return window.keplr;
  return null;
}

export function getPreferredWalletProvider() {
  if (typeof window === 'undefined') return null;
  let saved = '';
  try {
    saved = localStorage.getItem(WALLET_PROVIDER_KEY) || '';
  } catch { /* ignore */ }

  const spider = spiderApi();
  const keplr = keplrApi();
  if (saved === 'luxa' && spider) return { id: 'luxa', name: 'Spider Vault', api: spider };
  if (saved === 'keplr' && keplr) return { id: 'keplr', name: 'Keplr', api: keplr };
  if (spider && !keplr) return { id: 'luxa', name: 'Spider Vault', api: spider };
  if (keplr) return { id: 'keplr', name: 'Keplr', api: keplr };
  if (spider) return { id: 'luxa', name: 'Spider Vault', api: spider };
  return null;
}

function chainSuggestion() {
  const coin = { coinDenom: C.display, coinMinimalDenom: C.denom, coinDecimals: C.decimals ?? 6 };
  const prefix = C.prefix;
  return {
    chainId: C.chainId,
    chainName: C.name,
    rpc: getPreferredEndpoint(C, 'rpc'),
    rest: getPreferredEndpoint(C, 'lcd'),
    bip44: { coinType: C.coinType ?? 118 },
    bech32Config: {
      bech32PrefixAccAddr: prefix,
      bech32PrefixAccPub: prefix + 'pub',
      bech32PrefixValAddr: prefix + 'valoper',
      bech32PrefixValPub: prefix + 'valoperpub',
      bech32PrefixConsAddr: prefix + 'valcons',
      bech32PrefixConsPub: prefix + 'valconspub',
    },
    currencies: [coin],
    stakeCurrency: coin,
    feeCurrencies: [{ ...coin, gasPriceStep: C.gasPriceStep ?? { low: 0.01, average: 0.025, high: 0.04 } }],
  };
}

async function enableKeplr(api) {
  try {
    await api.enable(C.chainId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/no chain info/i.test(message) || typeof api.experimentalSuggestChain !== 'function') throw error;
    await Promise.all([
      fetchWithFallback(C, 'rpc', '/status').then(response => response.arrayBuffer()),
      fetchWithFallback(C, 'lcd', '/cosmos/base/tendermint/v1beta1/node_info').then(response => response.arrayBuffer()),
    ]);
    await api.experimentalSuggestChain(chainSuggestion());
    await api.enable(C.chainId);
  }
}

async function enableSpider(api) {
  if (typeof api.enable === 'function') await api.enable(C.chainId);
  else if (typeof api.connect === 'function') await api.connect();
}

async function readSigner(api) {
  if (typeof api.getOfflineSignerAuto === 'function') return api.getOfflineSignerAuto(C.chainId);
  if (typeof api.getOfflineSigner === 'function') return api.getOfflineSigner(C.chainId);
  if (typeof api.getOfflineSignerOnlyAmino === 'function') return api.getOfflineSignerOnlyAmino(C.chainId);
  return null;
}

async function spiderAddress(api) {
  if (typeof api.getKey === 'function') {
    const key = await api.getKey(C.chainId);
    const address = key?.bech32Address || (typeof key?.address === 'string' ? key.address : '');
    if (address) return address;
  }
  if (typeof api.getAccounts === 'function') {
    const accounts = await api.getAccounts(C.chainId);
    const first = Array.isArray(accounts) ? accounts[0] : null;
    const address = typeof first === 'string' ? first : (first?.address || first?.bech32Address || '');
    if (address) return address;
  }
  return '';
}

function toJsonSafe(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(toJsonSafe);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJsonSafe(item)]));
  }
  return value;
}

function txHashFrom(result) {
  return String(result?.transactionHash || result?.txHash || result?.hash || '');
}

function explainWalletError(error, name) {
  const message = error instanceof Error ? error.message : String(error);
  if (/VAULT_LOCKED/i.test(message)) return new Error('Spider Vault is locked. Unlock it in the extension, then try again.');
  if (/NO_WALLET_FOUND/i.test(message)) return new Error('Spider Vault has no account yet. Create or import a wallet in the extension.');
  if (/UNAUTHORIZED_ORIGIN/i.test(message)) return new Error(`Approve ${name} for this site, then try the transaction again.`);
  if (/reject|denied|cancel/i.test(message)) return new Error('Request cancelled.');
  return error instanceof Error ? error : new Error(message);
}

export async function broadcastWalletTx({ buildMessages, memo, expectedAddress, injectiveMessage }) {
  if (C.id === 'injective') {
    throw new Error(injectiveMessage || 'Injective signing is not supported by this transaction flow.');
  }

  let savedProvider = '';
  try {
    savedProvider = localStorage.getItem(WALLET_PROVIDER_KEY) || '';
  } catch { /* storage unavailable */ }

  if (savedProvider.startsWith('ledger-')) {
    const ledger = getActiveLedgerConnection();
    if (!ledger) {
      throw new Error('Ledger is not connected in this session. Reconnect your device before signing.');
    }
    if (ledger.chainId !== C.id) {
      throw new Error(`Ledger is connected to ${ledger.chainId}. Reconnect it for ${C.name} before signing.`);
    }

    const [account] = await ledger.signer.getAccounts();
    const address = account?.address || '';
    if (!address) throw new Error('Could not read the connected Ledger account.');
    if (expectedAddress && address !== expectedAddress) {
      throw new Error('The active Ledger account changed. Reconnect and try again.');
    }

    const averageGasPrice = C.gasPriceStep?.average ?? 0.025;
    const gasPrice = GasPrice.fromString(`${averageGasPrice}${C.denom}`);
    const client = await withEndpointFallback(
      C,
      'rpc',
      endpoint => SigningStargateClient.connectWithSigner(endpoint, ledger.signer, { gasPrice }),
    );
    try {
      const result = await client.signAndBroadcast(address, await buildMessages(address), 'auto', memo);
      if (result.code !== 0) throw new Error(result.rawLog || 'Transaction failed');
      return result.transactionHash;
    } finally {
      client.disconnect();
    }
  }

  const active = getPreferredWalletProvider();
  if (!active) throw new Error('No compatible wallet found. Install Spider Vault or Keplr.');

  const { id, name, api } = active;
  try {
    if (id === 'luxa') await enableSpider(api);
    else await enableKeplr(api);
  } catch (error) {
    throw explainWalletError(error, name);
  }

  if (id === 'keplr') {
    const signer = await readSigner(api);
    if (!signer) throw new Error('Keplr does not expose an offline Cosmos signer in this browser.');
    const accounts = await signer.getAccounts();
    const address = accounts[0]?.address || '';
    if (!address) throw new Error('No Keplr account connected');
    if (expectedAddress && address !== expectedAddress) {
      throw new Error('The active Keplr account changed. Reconnect and try again.');
    }
    const averageGasPrice = C.gasPriceStep?.average ?? 0.025;
    const gasPrice = GasPrice.fromString(`${averageGasPrice}${C.denom}`);
    const client = await withEndpointFallback(
      C,
      'rpc',
      endpoint => SigningStargateClient.connectWithSigner(endpoint, signer, { gasPrice }),
    );
    try {
      const result = await client.signAndBroadcast(address, await buildMessages(address), 'auto', memo);
      if (result.code !== 0) throw new Error(result.rawLog || 'Transaction failed');
      return result.transactionHash;
    } finally {
      client.disconnect();
    }
  }

  if (C.chainId !== 'luxa-1' && C.chainId !== 'luxa-testnet') {
    throw new Error(`Spider Vault signs only on LUXA. Connect Keplr to transact on ${C.name}.`);
  }
  if (typeof api.signAndBroadcast !== 'function') {
    throw new Error('Spider Vault cannot sign this transaction. Update the Spider Vault extension and reconnect.');
  }
  const address = await spiderAddress(api);
  if (!address) throw new Error('Could not read an address from Spider Vault. Connect the wallet first.');
  if (expectedAddress && address !== expectedAddress) {
    throw new Error('The active Spider Vault account changed. Reconnect and try again.');
  }
  try {
    const messages = toJsonSafe(await buildMessages(address));
    const result = await api.signAndBroadcast({ messages, fee: 'auto', memo });
    const hash = txHashFrom(result);
    if (!hash) throw new Error('Spider Vault did not return a transaction hash.');
    return hash;
  } catch (error) {
    throw explainWalletError(error, name);
  }
}
