import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet, LogOut, Copy, User, Repeat, X } from 'lucide-react';
import { C, chains, fetchWithFallback, getPreferredEndpoint } from './lib.js';
import { WALLET_PROVIDER_KEY, isSpiderWallet } from './signingClient.js';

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
  // Check gasPriceStep against the node's minimum-gas-prices before enabling transactions.
  feeCurrencies: [{ ...cur(c), gasPriceStep: c.gasPriceStep ?? { low: 0.01, average: 0.025, high: 0.04 } }],
});
const fmtAmt = (u, d) => {
  const base = 10n ** BigInt(d), b = BigInt(u), f = b % base;
  return (b / base).toLocaleString() + (f ? '.' + String(f).padStart(d, '0').replace(/0+$/, '').slice(0, 4) : '');
};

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
  const key = await k.getKey(c.chainId);
  return { address: key.bech32Address, name: key.name, id: c.id, provider: 'keplr', providerName: 'Keplr' };
}

async function connectWallet(c, preferred) {
  const chosen = preferred || (window.luxa && !window.keplr ? 'luxa' : 'keplr');
  if (chosen === 'luxa') return connectSpiderVault(c);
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
      if (saved === 'luxa' || saved === 'keplr') return saved;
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
    const c = chains.find(x => x.id === id);
    if (!c) return;
    const go = () => connectWallet(c, savedProv || undefined).then(setAcct).catch(() => {});
    if (window.keplr || window.luxa) go();
    else window.addEventListener('load', go, { once: true });
  }, []);

  useEffect(() => { // follow account switches made inside Keplr or Spider Vault
    const on = () => {
      const c = ref.current && chains.find(x => x.id === ref.current.id);
      if (c) connectWallet(c, ref.current?.provider).then(setAcct).catch(() => {});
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
    <Ctx.Provider value={{ acct, busy, connect, disconnect, setPicker, providerPref, setProviderPref }}>
      {children}
      {picker && <NetworkPicker />}
      {msg && (
        <div className="toast" role="status">
          {msg}{' '}
          {msg.startsWith('Keplr not found') && <a href="https://www.keplr.app/download" target="_blank" rel="noreferrer">Get Keplr</a>}
          {msg.startsWith('Spider Vault not found') && <a href="https://luxaecosystem.xyz/download.html" target="_blank" rel="noreferrer">Get Spider Vault</a>}
        </div>
      )}
    </Ctx.Provider>
  );
}

function NetworkPicker() {
  const { connect, setPicker, busy, providerPref, setProviderPref } = useKeplr();
  const hasSpider = typeof window !== 'undefined' && (isSpiderWallet(window.luxa) || isSpiderWallet(window.keplr) || Boolean(window.luxa));
  const hasKeplr = typeof window !== 'undefined' && Boolean(window.keplr) && !isSpiderWallet(window.keplr);

  useEffect(() => {
    const k = e => e.key === 'Escape' && setPicker(false);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [setPicker]);

  return (
    <div className="modal" onClick={() => setPicker(false)}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Connect wallet and network" onClick={e => e.stopPropagation()}>
        <button className="x" aria-label="Close" onClick={() => setPicker(false)}><X size={18} /></button>
        <h2 style={{ marginTop: 0 }}>Connect Wallet</h2>
        <p className="muted">Choose Spider Vault or Keplr, then select your network.</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={'net' + (providerPref === 'luxa' ? ' cur' : '')}
            style={{ flex: 1, justifyContent: 'center', minWidth: 130 }}
            onClick={() => setProviderPref('luxa')}
          >
            <img src="/wallets/luxa_vault.png" alt="Spider Vault" style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 8 }} />
            <b>Spider Vault</b>
            <span className="badge">{hasSpider ? 'Detected' : 'Extension'}</span>
          </button>
          <button
            type="button"
            className={'net' + (providerPref === 'keplr' ? ' cur' : '')}
            style={{ flex: 1, justifyContent: 'center', minWidth: 130 }}
            onClick={() => setProviderPref('keplr')}
          >
            <img src="/wallets/keplr.png" alt="Keplr" style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 8 }} />
            <b>Keplr</b>
            <span className="badge">{hasKeplr ? 'Detected' : 'Extension'}</span>
          </button>
        </div>
        <div className="grid">
          {chains.map(c => (
            <button key={c.id} className={'net' + (c.id === C.id ? ' cur' : '')} disabled={busy} onClick={() => connect(c, providerPref)}>
              {c.logo && <img src={c.logo} alt="" />}<b>{c.name}</b><span className="badge">{c.type || 'mainnet'}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function KeplrButton() {
  const { acct, busy, disconnect, setPicker } = useKeplr();
  const [menu, setMenu] = useState(false);
  const [bal, setBal] = useState(null);
  const box = useRef(null);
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
    const close = e => { if (box.current && !box.current.contains(e.target)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (!acct) {
    return (
      <button className="kbtn" disabled={busy} onClick={() => setPicker(true)}>
        <Wallet size={16} /> {busy ? 'Connecting…' : 'Connect Wallet'}
      </button>
    );
  }
  const a = acct.address;
  return (
    <div className="kwrap" ref={box}>
      <button className="kbtn on" onClick={() => setMenu(m => !m)}>
        {chain?.logo && <img src={chain.logo} alt="" width="18" height="18" />}{a.slice(0, 8)}…{a.slice(-4)}
      </button>
      {menu && (
        <div className="kmenu">
          <small>{acct.name} ({acct.providerName || 'Wallet'})</small>
          {bal && <strong>{bal}</strong>}
          <Link to={`/${acct.id}/account/${a}`} onClick={() => setMenu(false)}><User size={15} /> My account</Link>
          <button onClick={() => { navigator.clipboard?.writeText(a); setMenu(false); }}><Copy size={15} /> Copy address</button>
          <button onClick={() => { setMenu(false); setPicker(true); }}><Repeat size={15} /> Switch wallet / network</button>
          <button onClick={() => { disconnect(); setMenu(false); }}><LogOut size={15} /> Disconnect</button>
        </div>
      )}
    </div>
  );
}
