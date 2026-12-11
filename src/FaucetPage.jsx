import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Droplets, ExternalLink, Wallet } from 'lucide-react';
import { useKeplr } from './keplr.jsx';
import { fetchWithFallback } from './lib.js';

const FAUCET_API = import.meta.env.VITE_FAUCET_API || 'https://faucet.luxaecosystem.xyz/api/faucet/provider';
const FAUCET_POOL_ADDR = 'cosmos12xacdgeg0futlfywwv265e0mpx8e8mmagz8g42';
const CLAIM_AMOUNT = '0.5 ATOM (500000uatom)';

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
        if (!Number.isFinite(atoms)) throw new Error('The faucet balance returned an invalid amount.');
        setPoolBalance(`${atoms.toFixed(2)} ${chain.display}`);
      })
      .catch(fetchError => {
        if (fetchError.name !== 'AbortError' && !controller.signal.aborted) {
          setPoolError(fetchError.message || 'Unable to load faucet balance.');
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
      setError('The faucet is only available on Cosmos Provider Testnet.');
      return;
    }
    if (!target.startsWith(`${chain.prefix}1`)) {
      setError(`Please enter a valid ${chain.name} (${chain.prefix}1...) address.`);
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
        throw new Error(`Faucet returned an invalid response (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(data?.detail || `Faucet error (HTTP ${response.status})`);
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

      setResult({
        address: target,
        txHash: /^[\da-f]{64}$/i.test(txHash) ? txHash.toUpperCase() : '',
      });
    } catch (requestError) {
      setError(requestError.message || 'Unable to send testnet tokens right now.');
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
            <h2>{chain.name} Faucet</h2>
            <p className="muted">
              Request free testnet <strong>{chain.display}</strong> for transactions, staking, and IBC testing on <code>{chain.chainId}</code>.
            </p>
          </div>
        </div>

        {!isSupported ? (
          <div className="faucet-alert warn" role="status">
            <AlertCircle size={18} />
            <div>
              <strong>Testnet faucet only:</strong> distribution is available on{' '}
              <Link to="/cosmos-provider-testnet/faucet">Cosmos Provider Testnet (provider)</Link>.
            </div>
          </div>
        ) : (
          <>
            <div className="faucet-pool">
              <span>Faucet balance</span>
              <strong>{poolBalance || (poolError ? 'Unavailable' : 'Loading...')}</strong>
              {poolError && <p className="faucet-error" role="status">{poolError}</p>}
            </div>

            {!acct && (
              <button type="button" className="stake-btn ghost faucet-connect" onClick={() => setPicker(true)}>
                <Wallet size={16} /> Connect wallet
              </button>
            )}

            <form className="faucet-form" onSubmit={handleClaim}>
              <label htmlFor="faucet-address">Testnet wallet address</label>
              <input
                id="faucet-address"
                value={address}
                onChange={event => setAddress(event.target.value)}
                placeholder={`${chain.prefix}1...`}
                autoComplete="off"
                spellCheck="false"
                required
              />
              <button type="submit" disabled={loading}>
                <Droplets size={16} /> {loading ? 'Requesting...' : `Request ${CLAIM_AMOUNT}`}
              </button>
            </form>

            {error && <div className="faucet-alert error" role="alert"><AlertCircle size={18} /> {error}</div>}
            {result && (
              <div className="faucet-alert success" role="status">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Request sent to {result.address}</strong>
                  <p>{CLAIM_AMOUNT} requested.</p>
                  {result.txHash && (
                    <Link to={`/${chain.id}/tx/${result.txHash}`}>
                      View transaction <ExternalLink size={14} />
                    </Link>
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
