import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Droplets, ExternalLink, Wallet } from 'lucide-react';
import { useKeplr } from '../keplr.jsx';
import { fetchWithFallback } from '../lib.js';

const FAUCET_API = import.meta.env.VITE_FAUCET_API || 'https://faucet.luxaecosystem.xyz/api/faucet/provider';
const FAUCET_POOL_ADDR = 'cosmos12xacdgeg0futlfywwv265e0mpx8e8mmagz8g42';
const CLAIM_AMOUNT = '0.5 ATOM (500,000 uatom)';

export default function FaucetPage({ chain }) {
  const { acct, setPicker } = useKeplr();
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [poolBalance, setPoolBalance] = useState(null);
  const [poolError, setPoolError] = useState('');

  const isSupported = chain?.chainId === 'provider';

  useEffect(() => {
    setAddress(acct?.address?.startsWith(`${chain.prefix}1`) ? acct.address : '');
  }, [acct?.address, chain.prefix]);

  useEffect(() => {
    if (!isSupported) return undefined;
    const controller = new AbortController();
    setPoolBalance(null);
    setPoolError('');

    fetchWithFallback(chain, 'lcd', `/cosmos/bank/v1beta1/balances/${FAUCET_POOL_ADDR}`, {
      signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error(`LCD request failed (HTTP ${response.status})`);
        return response.json();
      })
      .then(data => {
        if (controller.signal.aborted) return;
        const balance = data?.balances?.find(item => item.denom === chain.denom);
        const atoms = balance ? Number(balance.amount) / 10 ** chain.decimals : 0;
        if (!Number.isFinite(atoms)) throw new Error('Il saldo del faucet non è valido.');
        setPoolBalance(`${atoms.toFixed(2)} ${chain.display}`);
      })
      .catch(fetchError => {
        if (fetchError.name !== 'AbortError' && !controller.signal.aborted) {
          setPoolError(`Impossibile caricare il saldo del faucet: ${fetchError.message || 'errore sconosciuto'}`);
        }
      });

    return () => controller.abort();
  }, [chain, chain.id, chain.decimals, chain.denom, chain.display, isSupported, result]);

  async function handleClaim(event) {
    event.preventDefault();
    setError('');
    setResult(null);

    const target = address.trim();
    if (!isSupported) {
      setError('Il faucet è disponibile solo sulla Cosmos Provider Testnet.');
      return;
    }
    if (!target.startsWith(`${chain.prefix}1`)) {
      setError(`Inserisci un indirizzo valido con prefisso ${chain.prefix}1...`);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(FAUCET_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: target }),
      });
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error(`Risposta non valida dal faucet (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(data?.detail || `Errore durante la richiesta al faucet (HTTP ${response.status}).`);
      }

      let txHash = data?.txhash || '';
      if (!txHash && data?.tx) {
        try {
          const transaction = typeof data.tx === 'string' ? JSON.parse(data.tx) : data.tx;
          txHash = transaction?.txhash || '';
        } catch {
          txHash = '';
        }
      }

      const txHashValue = typeof txHash === 'string' && /^[\da-f]{64}$/i.test(txHash)
        ? txHash.toUpperCase()
        : '';
      setResult({
        address: typeof data?.address === 'string' ? data.address : target,
        amount: data?.amount == null ? CLAIM_AMOUNT : String(data.amount),
        chainId: typeof data?.chain_id === 'string' ? data.chain_id : chain.chainId,
        txHash: txHashValue,
      });
      setAddress('');
    } catch (requestError) {
      setError(requestError.message || 'Impossibile contattare il server del faucet.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="faucet-wrap">
      <div className="faucet-card">
        <div className="faucet-head">
          <span className="faucet-ico" aria-hidden="true"><Droplets size={24} /></span>
          <div>
            <span className="faucet-tag">Cosmos ICS Testnet · provider</span>
            <h2>Faucet Testnet Provider</h2>
            <p className="muted">
              Richiedi <strong>0.5 ATOM (500,000 uatom)</strong> per testare validatori e consumer chain nell&apos;ecosistema LUXA.
            </p>
          </div>
        </div>

        {!isSupported ? (
          <div className="faucet-alert warn" role="status">
            <AlertCircle size={18} />
            <div>
              <strong>Faucet disponibile solo su testnet:</strong>{' '}
              <Link to="/cosmos-provider-testnet/faucet">Cosmos Provider Testnet (provider)</Link>.
            </div>
          </div>
        ) : (
          <>
            <div className="faucet-pool">
              <span>Saldo del faucet</span>
              <strong>{poolBalance || (poolError ? 'Non disponibile' : 'Caricamento...')}</strong>
              {poolError && <p className="faucet-error" role="status">{poolError}</p>}
            </div>

            {!acct && (
              <button type="button" className="stake-btn ghost faucet-connect" onClick={() => setPicker(true)}>
                <Wallet size={16} /> Connetti wallet
              </button>
            )}

            <form className="faucet-form" onSubmit={handleClaim}>
              <label htmlFor="faucet-address">Indirizzo wallet (cosmos1...)</label>
              <input
                id="faucet-address"
                value={address}
                onChange={event => setAddress(event.target.value)}
                placeholder="cosmos1..."
                autoComplete="off"
                spellCheck="false"
                disabled={loading}
                required
              />
              <button type="submit" disabled={loading || !address.trim()}>
                <Droplets size={16} /> {loading ? 'Invio transazione in corso...' : 'Richiedi 0.5 ATOM'}
              </button>
            </form>

            {error && <div className="faucet-alert error" role="alert"><AlertCircle size={18} /> {error}</div>}
            {result && (
              <div className="faucet-alert success" role="status">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Token inviati con successo!</strong>
                  <p>Indirizzo: <code>{result.address}</code></p>
                  <p>Importo: <code>{result.amount}</code> ({result.chainId})</p>
                  {result.txHash && (
                    <>
                      <p className="faucet-tx-hash">Tx Hash: <code>{result.txHash}</code></p>
                      <Link to={`/${chain.id}/tx/${result.txHash}`}>
                        Visualizza transazione <ExternalLink size={14} />
                      </Link>
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
