import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Wallet, LogOut, Copy, Repeat, X, Search, ArrowLeft, Usb, Bluetooth, Check, ChevronRight, ArrowRight, History } from 'lucide-react';
import { C, chains, fetchWithFallback, getPreferredEndpoint } from './lib.js';
import { WALLET_PROVIDER_KEY, isSpiderWallet } from './signingClient.js';
import { connectLedgerUsb, connectLedgerBle, disconnectLedger } from './ledger.js';

const Ctx = createContext(null);
export const useKeplr = () => useContext(Ctx);

const KEY = 'explorer:keplr-chain'; // only the chain id is remembered, never keys
const bech32 = p => ({
  bech32PrefixAccAddr: p, bech32PrefixAccPub: p + 'pub',
  bech32PrefixValAddr: p + 'valoper', bech32PrefixValPub: p + 'valoperpub',
  bech32PrefixConsAddr: p + 'valcons', bech32PrefixConsPub: p + 'valconspub',
});
const cur = c => ({ coinDenom: c.display, coinMinimalDenom: c.denom, coinDecimals: c.decimals ?? 6 });
const chainInfo = c => ({
  chainId: c.chainId, chainName: c.name,
  rpc: getPreferredEndpoint(c, 'rpc'), rest: getPreferredEndpoint(c, 'lcd'),
  bip44: { coinType: c.coinType ?? 118 }, bech32Config: bech32(c.prefix),
  currencies: [cur(c)], stakeCurrency: cur(c),
  ...(c.chainId === 'provider' ? { features: ['stargate', 'ibc-transfer'] } : {}),
  // Check gasPriceStep against the node's minimum-gas-prices before enabling transactions.
  feeCurrencies: [{ ...cur(c), gasPriceStep: c.gasPriceStep ?? { low: 0.01, average: 0.025, high: 0.04 } }],
});
const fmtAmt = (u, d) => {
  const base = 10n ** BigInt(d), b = BigInt(u), f = b % base;
  return (b / base).toLocaleString() + (f ? '.' + String(f).padStart(d, '0').replace(/0+$/, '').slice(0, 4) : '');
};

function getWalletMeta(provider) {
  if (provider === 'luxa') return { name: 'Spider Vault', icon: '/wallets/spider_vault.png', isLedger: false };
  if (provider === 'ledger-usb') return { name: 'Ledger (USB)', icon: null, isLedger: 'usb' };
  if (provider === 'ledger-ble') return { name: 'Ledger (Bluetooth)', icon: null, isLedger: 'ble' };
  return { name: 'Keplr', icon: '/wallets/keplr.png', isLedger: false };
}

async function connectSpiderVault(c) {
  const v = isSpiderWallet(window.luxa) ? window.luxa : (isSpiderWallet(window.keplr) ? window.keplr : window.luxa);
  if (!v) throw new Error('NO_SPIDER');
  let res = null;
  if (typeof v.enable === 'function') res = await v.enable(c.chainId);
  else if (typeof v.connect === 'function') res = await v.connect();

  let address = typeof res === 'string' ? res : (res?.bech32Address || res?.address || '');
  let name = res?.name || 'Spider Vault';

  if (!address && typeof v.getKey === 'function') {
    const k = await v.getKey(c.chainId);
    address = k?.bech32Address || (typeof k?.address === 'string' ? k.address : '');
    if (k?.name) name = k.name;
  }
  if (!address && typeof v.getAccounts === 'function') {
    const accs = await v.getAccounts(c.chainId);
    const first = Array.isArray(accs) ? accs[0] : null;
    address = typeof first === 'string' ? first : (first?.address || first?.bech32Address || '');
  }
  if (!address) throw new Error('Could not read address from Spider Vault.');
  return { address, name, id: c.id, provider: 'luxa', providerName: 'Spider Vault' };
}

async function connectKeplr(c) {
  const k = window.keplr;
  if (!k || isSpiderWallet(k)) throw new Error('NO_KEPLR');
  if (c.chainId === 'provider') {
    if (typeof k.experimentalSuggestChain !== 'function') {
      throw new Error('This Keplr version cannot add custom networks. Update Keplr and try again.');
    }
    await k.experimentalSuggestChain(chainInfo(c));
    await k.enable(c.chainId);
  } else {
    try { await k.enable(c.chainId); }
    catch (e) {
      if (!/no chain info/i.test(e?.message || '')) throw e;
      await Promise.all([
        fetchWithFallback(c, 'rpc', '/status').then(response => response.arrayBuffer()),
        fetchWithFallback(c, 'lcd', '/cosmos/base/tendermint/v1beta1/node_info').then(response => response.arrayBuffer()),
      ]);
      await k.experimentalSuggestChain(chainInfo(c)); // adds the network to Keplr if it is unknown
      await k.enable(c.chainId);
    }
  }
  const key = await k.getKey(c.chainId);
  return { address: key.bech32Address, name: key.name, id: c.id, provider: 'keplr', providerName: 'Keplr' };
}

async function connectWallet(c, preferred) {
  const chosen = preferred || (window.luxa && !window.keplr ? 'luxa' : 'keplr');
  if (chosen === 'luxa') return connectSpiderVault(c);
  if (chosen === 'ledger-usb') return connectLedgerUsb(c);
  if (chosen === 'ledger-ble') return connectLedgerBle(c);
  return connectKeplr(c);
}

export function KeplrProvider({ children }) {
  const [acct, setAcct] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [picker, setPicker] = useState(false);
  const [providerPref, setProviderPref] = useState(() => {
    try {
      const saved = localStorage.getItem(WALLET_PROVIDER_KEY);
      if (['luxa', 'keplr', 'ledger-usb', 'ledger-ble'].includes(saved)) return saved;
    } catch { /* ignore */ }
    return typeof window !== 'undefined' && window.luxa && !window.keplr ? 'luxa' : 'keplr';
  });
  const ref = useRef(null);
  ref.current = acct;

  const connect = useCallback(async (c, overrideProvider) => {
    const prov = overrideProvider || providerPref;
    setBusy(true); setMsg('');
    try {
      const next = await connectWallet(c, prov);
      if (!next.provider.startsWith('ledger-')) await disconnectLedger();
      setAcct(next);
      setProviderPref(next.provider);
      setPicker(false);
      try {
        localStorage.setItem(KEY, c.id);
        localStorage.setItem(WALLET_PROVIDER_KEY, next.provider);
      } catch { /* storage unavailable */ }
    } catch (e) {
      const m = e?.message || '';
      setMsg(
        m === 'NO_SPIDER'
          ? 'Spider Vault not found. Install the Spider Vault extension or switch to Keplr.'
          : m === 'NO_KEPLR'
            ? 'Keplr not found. Install the extension, switch to Spider Vault, or open this page in the Keplr app browser.'
            : /VAULT_LOCKED/i.test(m)
              ? 'Spider Vault is locked. Unlock it in the extension popup, then connect again.'
              : /reject|denied|cancel/i.test(m) ? 'Request cancelled.' : m || 'Could not connect.'
      );
    } finally { setBusy(false); }
  }, [providerPref]);

  const disconnect = useCallback(() => {
    const curChain = ref.current?.id ? chains.find(x => x.id === ref.current.id) : C;
    try {
      if (ref.current?.provider === 'luxa' && typeof window.luxa?.disconnect === 'function') {
        window.luxa.disconnect();
      } else if (ref.current?.provider === 'keplr' && typeof window.keplr?.disable === 'function' && curChain?.chainId) {
        window.keplr.disable(curChain.chainId);
      } else if (ref.current?.provider?.startsWith('ledger-')) {
        disconnectLedger().catch(() => {});
      }
    } catch { /* ignore */ }
    setAcct(null);
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(WALLET_PROVIDER_KEY);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { // silently restore the previous session
    let id, savedProv;
    try {
      id = localStorage.getItem(KEY);
      savedProv = localStorage.getItem(WALLET_PROVIDER_KEY);
    } catch { /* ignore */ }
    if (savedProv?.startsWith('ledger-')) return;
    const c = chains.find(x => x.id === id);
    if (!c) return;
    const go = () => connectWallet(c, savedProv || undefined).then(setAcct).catch(() => {});
    if (window.keplr || window.luxa) go();
    else window.addEventListener('load', go, { once: true });
  }, []);

  useEffect(() => { // follow account switches made inside Keplr or Spider Vault
    const on = () => {
      const c = ref.current && chains.find(x => x.id === ref.current.id);
      if (c && !ref.current?.provider?.startsWith('ledger-')) {
        connectWallet(c, ref.current?.provider).then(setAcct).catch(() => {});
      }
    };
    window.addEventListener('keplr_keystorechange', on);
    window.addEventListener('luxa#accountsChanged', on);
    return () => {
      window.removeEventListener('keplr_keystorechange', on);
      window.removeEventListener('luxa#accountsChanged', on);
    };
  }, []);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 7000);
    return () => clearTimeout(t);
  }, [msg]);

  return (
    <Ctx.Provider value={{ acct, busy, connect, disconnect, setPicker, providerPref, setProviderPref, msg }}>
      {children}
      {picker && <NetworkPicker />}
      {msg && (
        <div className="toast" role="status">
          {msg}{' '}
          {msg.startsWith('Keplr not found') && <a href="https://www.keplr.app/download" target="_blank" rel="noreferrer">Get Keplr</a>}
          {msg.startsWith('Spider Vault not found') && <a href="https://chromewebstore.google.com/detail/spider-vault/jfhaclclifggggclkpeakpgddohpdbmm" target="_blank" rel="noreferrer">Get Spider Vault</a>}
        </div>
      )}
    </Ctx.Provider>
  );
}

function NetworkPicker() {
  const { connect, setPicker, busy, providerPref, setProviderPref, msg } = useKeplr();
  const [step, setStep] = useState('wallet');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const hasSpider = typeof window !== 'undefined' && (isSpiderWallet(window.luxa) || isSpiderWallet(window.keplr) || Boolean(window.luxa));
  const hasKeplr = typeof window !== 'undefined' && Boolean(window.keplr) && !isSpiderWallet(window.keplr);
  const meta = getWalletMeta(providerPref);
  const walletName = meta.name;
  const needle = query.trim().toLowerCase();
  const visibleChains = chains.filter(c => !c.evmChainId && (!needle || [c.name, c.id, c.chainId, c.display].some(v => String(v || '').toLowerCase().includes(needle))));

  useEffect(() => {
    const k = e => e.key === 'Escape' && setPicker(false);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [setPicker]);

  const chooseWallet = (id) => {
    setProviderPref(id);
    setStep('chain');
  };

  return (
    <div className="modal" onClick={() => !busy && setPicker(false)}>
      <div className="sheet connect-sheet" role="dialog" aria-modal="true" aria-label="Connect wallet" onClick={e => e.stopPropagation()}>
        <button className="x" aria-label="Close" onClick={() => setPicker(false)} disabled={busy}><X size={18} /></button>
        <div className="connect-steps">
          <span className={step === 'wallet' ? 'on' : ''}>1 · Wallet</span>
          <span className={step === 'chain' ? 'on' : ''}>2 · Network</span>
          <span className={step === 'ready' ? 'on' : ''}>3 · Ready</span>
        </div>

        {step === 'wallet' && (
          <div className="connect-step" key="wallet">
            <p className="connect-kicker">Welcome</p>
            <h2>Choose your wallet</h2>
            <p className="muted">Select Spider Vault, Keplr, or connect a Ledger hardware wallet.</p>
            <div className="wallet-hero">
              <button type="button" className="wallet-card" onClick={() => chooseWallet('luxa')}>
                <img src="/wallets/spider_vault.png" alt="Spider Vault" />
                <b>Spider Vault</b>
                <span>Official LUXA wallet</span>
                <em>{hasSpider ? 'Detected' : 'Install extension'}</em>
              </button>
              <button type="button" className="wallet-card" onClick={() => chooseWallet('keplr')}>
                <img src="/wallets/keplr.png" alt="" />
                <b>Keplr</b>
                <span>Cosmos wallet</span>
                <em>{hasKeplr ? 'Detected' : 'Install extension'}</em>
              </button>
            </div>
            <div className="ledger-list">
              <button type="button" className="ledger-row" disabled={busy} onClick={() => chooseWallet('ledger-usb')}>
                <span className="ledger-logo-box" aria-hidden="true">[ ]</span>
                <Usb size={16} className="ledger-conn-ico" />
                <span>Ledger (USB)</span>
              </button>
              <button type="button" className="ledger-row" disabled={busy} onClick={() => chooseWallet('ledger-ble')}>
                <span className="ledger-logo-box" aria-hidden="true">[ ]</span>
                <Bluetooth size={16} className="ledger-conn-ico" />
                <span>Ledger (Bluetooth)</span>
              </button>
            </div>
          </div>
        )}

        {step === 'chain' && (
          <div className="connect-step" key="chain">
            <button type="button" className="connect-back" onClick={() => setStep('wallet')}><ArrowLeft size={15} /> Back</button>
            <p className="connect-kicker">{walletName}</p>
            <h2>Choose a network</h2>
            <p className="muted">Search the chain you want to open with {walletName}.</p>
            <label className="connect-search">
              <Search size={16} />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search networks" autoFocus />
            </label>
            <div className="grid">
              {visibleChains.map(c => (
                <button key={c.id} type="button" className={'net' + (picked?.id === c.id ? ' cur' : '')} onClick={() => { setPicked(c); setStep('ready'); }}>
                  {c.logo && <img src={c.logo} alt="" />}<b>{c.name}</b><span className="badge">{c.type || 'mainnet'}</span>
                </button>
              ))}
            </div>
            {visibleChains.length === 0 && <p className="muted">No network matches your search.</p>}
          </div>
        )}

        {step === 'ready' && picked && (
          <div className="connect-step" key="ready">
            <button type="button" className="connect-back" onClick={() => setStep('chain')} disabled={busy}><ArrowLeft size={15} /> Back</button>
            <p className="connect-kicker">Good continuation</p>
            <h2>You are ready to continue</h2>
            <div className="connect-ready">
              {meta.icon ? (
                <img src={meta.icon} alt="" />
              ) : (
                <span className="ledger-ready-badge" aria-hidden="true">
                  {meta.isLedger === 'usb' ? <Usb size={20} /> : <Bluetooth size={20} />}
                </span>
              )}
              {picked.logo && <img src={picked.logo} alt="" />}
              <div>
                <b>{walletName}</b>
                <span>on {picked.name}</span>
              </div>
            </div>
            <p className="muted">
              {meta.isLedger
                ? 'Unlock your Ledger and open the Cosmos app before connecting. Transactions are confirmed on the device.'
                : 'Balances, staking, and governance are available as soon as the wallet approves this connection.'}
            </p>
            {msg && <p className="connect-error" role="alert">{msg}</p>}
            <button type="button" className="kbtn connect-go" disabled={busy} onClick={() => connect(picked, providerPref)}>
              {busy ? 'Connecting…' : 'Continue'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function KeplrButton() {
  const { acct, busy, disconnect, setPicker } = useKeplr();
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const [bal, setBal] = useState(null);
  const chain = acct && chains.find(c => c.id === acct.id);

  useEffect(() => {
    if (!chain) { setBal(null); return; }
    let live = true;
    fetchWithFallback(chain, 'lcd', `/cosmos/bank/v1beta1/balances/${acct.address}`)
      .then(response => {
        if (!response.ok) throw new Error(`Balance request failed (HTTP ${response.status})`);
        return response.json();
      })
      .then(d => { const b = (d.balances || []).find(x => x.denom === chain.denom); if (live) setBal(fmtAmt(b?.amount || '0', chain.decimals ?? 6) + ' ' + chain.display); })
      .catch(() => live && setBal(null));
    return () => { live = false; };
  }, [acct?.address, chain?.id]); // eslint-disable-line

  useEffect(() => {
    if (!menu) return;
    const onKey = e => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  if (!acct) {
    return (
      <button className="kbtn" disabled={busy} onClick={() => setPicker(true)}>
        <Wallet size={16} /> {busy ? 'Connecting…' : 'Connect Wallet'}
      </button>
    );
  }
  const a = acct.address;
  const shortAddr = `${a.slice(0, 7)}...${a.slice(-5)}`;
  const copyAddress = () => {
    navigator.clipboard?.writeText(a);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <button className="kbtn on" onClick={() => setMenu(true)} title={a}>
        <img src="/images/wallet-avatar.png" alt="" className="wallet-pill-avatar" />
        <span>{shortAddr}</span>
      </button>

      {menu && createPortal(
        <div className="modal profile-modal-backdrop" onClick={() => setMenu(false)}>
          <div className="sheet profile-modal-sheet" role="dialog" aria-modal="true" aria-label="Wallet Profile" onClick={e => e.stopPropagation()}>
            <div className="profile-modal-head">
              <h3>Profile</h3>
              <button type="button" className="profile-modal-close" aria-label="Close" onClick={() => setMenu(false)}>
                <X size={17} />
              </button>
            </div>

            <div className="profile-avatar-hero">
              <img src="/images/wallet-avatar.png" alt="Wallet Avatar" className="profile-avatar-img" />
              <div className="profile-hero-addr">{shortAddr}</div>
            </div>

            <div className="profile-box">
              <div className="profile-box-top">
                <span className="profile-box-label">
                  <Wallet size={14} /> Balance
                </span>
                <Link to={`/${acct.id}/account/${a}`} className="profile-view-link" onClick={() => setMenu(false)}>
                  View all assets <ArrowRight size={13} />
                </Link>
              </div>
              <div className="profile-balance-val">{bal || `0.00 ${chain?.display || ''}`}</div>
              <Link to={`/${acct.id}/account/${a}`} className="profile-tx-row" onClick={() => setMenu(false)}>
                <span><History size={14} /> Transactions</span>
                <ChevronRight size={15} />
              </Link>
            </div>

            <div className="profile-box">
              <div className="profile-box-label" style={{ marginBottom: 10 }}>
                <Wallet size={14} /> Wallet
              </div>
              <div className="profile-wallet-row">
                <div className="profile-wallet-left">
                  <img src={chain?.logo || '/logos/logo_luxa.png'} alt="" className="profile-chain-icon" />
                  <div>
                    <div className="profile-chain-name">{chain?.name || acct.name}</div>
                    <button type="button" className="profile-copy-addr" onClick={copyAddress} title="Copy address">
                      <span>{shortAddr}</span>
                      {copied ? <Check size={13} color="#34d399" /> : <Copy size={13} />}
                    </button>
                  </div>
                </div>
                <div className="profile-wallet-actions">
                  <button type="button" className="profile-icon-btn" title="Switch wallet / network" onClick={() => { setMenu(false); setPicker(true); }}>
                    <Repeat size={15} />
                  </button>
                  <button type="button" className="profile-icon-btn is-danger" title="Disconnect" onClick={() => { disconnect(); setMenu(false); }}>
                    <LogOut size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
